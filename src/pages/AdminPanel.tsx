import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LayoutDashboard,
  Users,
  CreditCard,
  Crown,
  BarChart3,
  Mic,
  BookOpen,
  Settings,
  ShieldCheck,
  ArrowLeft,
  Menu,
  X,
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Ban,
  Eye,
  Clock,
  AlertTriangle,
  Sparkles,
  FileText,
  Calendar,
  TrendingUp,
  LogOut,
  Check,
  Lock,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SubscriptionService } from '../services/subscriptionService';
import {
  AdminOverviewData,
  AdminAnalyticsData,
  AdminAuditLog,
  PlatformSettings,
  SubscriptionPaymentRequest,
  UserSubscriptionProfile,
} from '../types/subscription';
import { useToast } from '../components/Toast';

type AdminTab =
  | 'dashboard'
  | 'users'
  | 'payments'
  | 'pro'
  | 'analytics'
  | 'speaking'
  | 'vocabulary'
  | 'audit'
  | 'settings';

type UserFilter = 'all' | 'free' | 'pro' | 'expired' | 'blocked' | 'online' | 'offline';
type PaymentFilter = 'all' | 'pending' | 'approved' | 'rejected';

interface AdminPanelProps {
  onBackToApp: () => void;
}

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function timeAgo(iso?: string | null): string {
  if (!iso) return 'Never';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function getDaysRemaining(iso?: string | null): number | null {
  if (!iso) return null;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return null;
  return Math.ceil((ts - Date.now()) / (24 * 60 * 60 * 1000));
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onBackToApp }) => {
  const { user, profile, logout } = useAuth();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [users, setUsers] = useState<UserSubscriptionProfile[]>([]);
  const [requests, setRequests] = useState<SubscriptionPaymentRequest[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalyticsData | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [settingsForm, setSettingsForm] = useState<PlatformSettings>({
    pro_price_som: 5000,
    pro_duration_days: 30,
    free_daily_speaking_limit_minutes: 10,
    payment_card_number: '',
    payment_card_holder: '',
    payment_phone: '',
    payment_instructions: '',
    support_telegram: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  // Filters & search
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [auditSearch, setAuditSearch] = useState('');

  // Modals
  const [selectedUser, setSelectedUser] = useState<UserSubscriptionProfile | null>(null);
  const [proDurationInput, setProDurationInput] = useState<number>(30);
  const [limitInput, setLimitInput] = useState<number>(10);
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [userActionBusy, setUserActionBusy] = useState(false);

  // Payment Review Modals
  const [receiptModal, setReceiptModal] = useState<{
    request: SubscriptionPaymentRequest;
    url: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [approveModal, setApproveModal] = useState<{
    request: SubscriptionPaymentRequest;
    days: number;
  } | null>(null);
  const [rejectModal, setRejectModal] = useState<{
    request: SubscriptionPaymentRequest;
    reason: string;
  } | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);

  const loadAll = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    setLoadError(null);

    try {
      const [ov, usrRes, reqs, an, logs] = await Promise.all([
        SubscriptionService.getAdminOverview(),
        SubscriptionService.getAdminUsers(),
        SubscriptionService.getAdminRequests(),
        SubscriptionService.getAdminAnalytics(),
        SubscriptionService.getAdminAuditLogs(),
      ]);
      setOverview(ov);
      setUsers(usrRes.users);
      setRequests(reqs);
      setAnalytics(an);
      setAuditLogs(logs);
      if (isInitial && ov.settings) {
        setSettingsForm({
          pro_price_som: ov.settings.pro_price_som,
          pro_duration_days: ov.settings.pro_duration_days,
          free_daily_speaking_limit_minutes: ov.settings.free_daily_speaking_limit_minutes,
          payment_card_number: ov.settings.payment_card_number || '',
          payment_card_holder: ov.settings.payment_card_holder || '',
          payment_phone: ov.settings.payment_phone || '',
          payment_instructions: ov.settings.payment_instructions || '',
          support_telegram: ov.settings.support_telegram || '',
        });
      }
      // Keep selectedUser synced with refreshed data
      setSelectedUser((prev) =>
        prev ? usrRes.users.find((u) => u.user_id === prev.user_id) || prev : null
      );
    } catch (err: any) {
      setLoadError(err?.message || "Admin ma'lumotlarini yuklashda xatolik.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll(true);
  }, [loadAll]);

  // Auto-refresh every 15s for real-time online users, payments & registrations
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      loadAll(false);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadAll]);

  // Cleanup blob URL when receipt modal closes
  const closeReceiptModal = () => {
    if (receiptModal?.url) {
      URL.revokeObjectURL(receiptModal.url);
    }
    setReceiptModal(null);
  };

  const openReceipt = async (request: SubscriptionPaymentRequest) => {
    setReceiptModal({ request, url: null, loading: true, error: null });
    try {
      const url = await SubscriptionService.fetchAdminReceiptUrl(request.id);
      setReceiptModal({ request, url, loading: false, error: null });
    } catch (err: any) {
      setReceiptModal({
        request,
        url: null,
        loading: false,
        error: err?.message || 'Chek rasmi yuklanmadi.',
      });
    }
  };

  const openUserDetail = (u: UserSubscriptionProfile) => {
    setSelectedUser(u);
    setProDurationInput(overview?.settings.pro_duration_days || 30);
    setLimitInput(u.daily_speaking_limit || 10);
    setBlockReasonInput(u.blocked_reason || '');
  };

  const handleUserAction = async (
    targetUserId: string,
    payload: Parameters<typeof SubscriptionService.adminUpdateUser>[1],
    successMsg: string
  ) => {
    setUserActionBusy(true);
    try {
      const updated = await SubscriptionService.adminUpdateUser(targetUserId, payload);
      setSelectedUser((prev) => (prev?.user_id === targetUserId ? updated : prev));
      toast.success(successMsg);
      await loadAll(false);
    } catch (err: any) {
      toast.error(err?.message || 'Amalni bajarishda xatolik.');
    } finally {
      setUserActionBusy(false);
    }
  };

  const handleConfirmApprove = async () => {
    if (!approveModal) return;
    setReviewBusy(true);
    try {
      await SubscriptionService.adminReviewRequest(approveModal.request.id, 'approved', {
        durationDays: Math.max(1, Number(approveModal.days) || 30),
      });
      toast.success("To'lov tasdiqlandi va PRO faollashtirildi!");
      setApproveModal(null);
      await loadAll(false);
    } catch (err: any) {
      toast.error(err?.message || 'Tasdiqlashda xatolik.');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectModal) return;
    setReviewBusy(true);
    try {
      await SubscriptionService.adminReviewRequest(rejectModal.request.id, 'rejected', {
        rejectionReason: rejectModal.reason.trim() || 'Receipt is invalid.',
      });
      toast.success('Ariza rad etildi.');
      setRejectModal(null);
      await loadAll(false);
    } catch (err: any) {
      toast.error(err?.message || 'Rad etishda xatolik.');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const saved = await SubscriptionService.adminUpdateSettings(settingsForm);
      setSettingsForm({
        ...saved,
        payment_instructions: saved.payment_instructions || '',
        support_telegram: saved.support_telegram || '',
      });
      toast.success('Sozlamalar muvaffaqiyatli saqlandi!');
      await loadAll(false);
    } catch (err: any) {
      toast.error(err?.message || 'Sozlamalarni saqlashda xatolik.');
    } finally {
      setSavingSettings(false);
    }
  };

  // Filtered users
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (q) {
        const hit =
          (u.email || '').toLowerCase().includes(q) ||
          (u.display_name || '').toLowerCase().includes(q) ||
          (u.user_id || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (userFilter === 'free') return !u.is_pro_active;
      if (userFilter === 'pro') return Boolean(u.is_pro_active);
      if (userFilter === 'expired') return Boolean(u.is_pro_expired);
      if (userFilter === 'blocked') return Boolean(u.is_blocked);
      if (userFilter === 'online') return u.online_status === 'online';
      if (userFilter === 'offline') return u.online_status !== 'online';
      return true;
    });
  }, [users, userSearch, userFilter]);

  // Filtered payments
  const filteredRequests = useMemo(() => {
    if (paymentFilter === 'all') return requests;
    return requests.filter((r) => r.status === paymentFilter);
  }, [requests, paymentFilter]);

  // Filtered audit logs
  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        (l.admin_email || '').toLowerCase().includes(q) ||
        (l.target_user_id || '').toLowerCase().includes(q)
    );
  }, [auditLogs, auditSearch]);

  const proActiveUsers = useMemo(() => users.filter((u) => u.is_pro_active), [users]);
  const proExpiringSoonUsers = useMemo(() => users.filter((u) => u.is_pro_expiring_soon), [users]);
  const proExpiredUsers = useMemo(() => users.filter((u) => u.is_pro_expired), [users]);

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'users', label: 'Users', icon: Users, badge: overview?.totalUsers },
    {
      id: 'payments',
      label: 'Payments',
      icon: CreditCard,
      badge: overview?.pendingRequests || undefined,
    },
    { id: 'pro', label: 'PRO', icon: Crown, badge: overview?.expiringSoonPro || undefined },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'speaking', label: 'Speaking', icon: Mic },
    { id: 'vocabulary', label: 'Vocabulary', icon: BookOpen },
    { id: 'audit', label: 'Audit Logs', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  // Simple SVG bar chart helper for last 7 days
  const renderDailyChart = (data: AdminOverviewData['dailyActiveChart'], showNew = false) => {
    const maxVal = Math.max(
      1,
      ...data.map((d) => (showNew ? Math.max(d.activeUsers, d.newUsers) : d.activeUsers))
    );
    return (
      <div className="space-y-3">
        <div className="h-48 flex items-end gap-2 sm:gap-3 pt-6 pb-1 px-1">
          {data.map((day) => {
            const activePct = Math.round((day.activeUsers / maxVal) * 100);
            const newPct = Math.round((day.newUsers / maxVal) * 100);
            return (
              <div key={day.date} className="flex-1 flex flex-col items-center gap-2 h-full group">
                <div className="flex-1 w-full flex items-end justify-center gap-1">
                  <div
                    className="w-full max-w-[34px] rounded-t-lg bg-gradient-to-t from-amber-500/80 to-amber-300 relative transition-all duration-300 group-hover:brightness-110"
                    style={{ height: `${Math.max(day.activeUsers > 0 ? 12 : 4, activePct)}%` }}
                    title={`${day.date}: ${day.activeUsers} active users`}
                  >
                    <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-amber-300 whitespace-nowrap">
                      {day.activeUsers}
                    </span>
                  </div>
                  {showNew && (
                    <div
                      className="w-full max-w-[20px] rounded-t-lg bg-gradient-to-t from-emerald-600/80 to-emerald-400 relative transition-all duration-300"
                      style={{ height: `${Math.max(day.newUsers > 0 ? 12 : 4, newPct)}%` }}
                      title={`${day.date}: ${day.newUsers} new users`}
                    >
                      <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] font-bold text-emerald-300 whitespace-nowrap">
                        {day.newUsers}
                      </span>
                    </div>
                  )}
                </div>
                <div className="text-[11px] font-semibold text-slate-400">{day.label}</div>
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[11px] text-slate-400 border-t border-white/5 pt-2.5">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" />
              Active Users
            </span>
            {showNew && (
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-400" />
                New Registrations
              </span>
            )}
          </div>
          <span>Last 7 days</span>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#070a11] text-slate-100 flex antialiased">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-64 bg-[#090d16] border-r border-white/10 h-screen sticky top-0 shrink-0">
        <div className="p-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 flex items-center justify-center text-slate-950 font-black shadow-lg shadow-amber-400/20">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-base font-black text-white tracking-tight">
              Vocab<span className="text-amber-400">AI</span> Admin
            </div>
            <div className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
              Control Center
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                  active
                    ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                      item.id === 'payments'
                        ? 'bg-amber-400 text-slate-950'
                        : item.id === 'pro'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-2">
          <button
            onClick={onBackToApp}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs font-bold text-slate-200 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>VocabAI ga qaytish</span>
          </button>
          <div className="flex items-center justify-between px-2 pt-1 text-[11px] text-slate-400">
            <span className="truncate">{profile?.name || user?.email}</span>
            <button
              onClick={() => logout()}
              className="p-1 text-slate-400 hover:text-rose-400"
              title="Logout"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#090d16] border-r border-white/10 flex flex-col h-full">
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <span className="font-black text-white">VocabAI Admin</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg bg-slate-900 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => selectTab(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold ${
                      active
                        ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                        : 'text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-white/10">
              <button
                onClick={onBackToApp}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs font-bold text-slate-200"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>VocabAI ga qaytish</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 bg-[#080c14]/90 backdrop-blur-xl border-b border-white/10 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-slate-900 border border-white/10 text-slate-300"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-black text-white capitalize">
                {activeTab === 'audit' ? 'Audit Logs' : activeTab === 'pro' ? 'PRO Subscriptions' : activeTab}
              </h1>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Real-time VocabAI platform boshqaruvi •{' '}
                <span className="text-amber-300 font-semibold">
                  {overview?.dataSource === 'supabase' ? 'Supabase DB' : 'Server Store'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setAutoRefresh((v) => !v)}
              className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                autoRefresh
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-900 text-slate-400 border-white/10'
              }`}
              title="Auto-refresh every 15 seconds"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  autoRefresh ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                }`}
              />
              <span>Live 15s</span>
            </button>
            <button
              onClick={() => loadAll(false)}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs font-bold text-slate-200 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-amber-400' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </header>

        {/* Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {loadError && (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <span>{loadError}</span>
              </div>
              <button
                onClick={() => loadAll(true)}
                className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-xs font-bold hover:bg-rose-500/30"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl bg-slate-900/60 border border-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <>
              {/* ============ DASHBOARD TAB ============ */}
              {activeTab === 'dashboard' && overview && (
                <div className="space-y-6">
                  {overview.expiringSoonPro > 0 && (
                    <div className="p-4 rounded-2xl bg-amber-400/10 border border-amber-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 text-amber-200 text-sm font-semibold">
                        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                        <span>
                          {overview.expiringSoonPro} ta PRO foydalanuvchining obunasi 3 kun ichida tugaydi.
                        </span>
                      </div>
                      <button
                        onClick={() => setActiveTab('pro')}
                        className="px-3.5 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-xs self-start sm:self-auto"
                      >
                        Ko'rish
                      </button>
                    </div>
                  )}

                  {/* 8 Real Dashboard Cards */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>Total Users</span>
                        <Users className="w-4 h-4 text-sky-400" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {overview.totalUsers}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Free: {overview.freeUsers} • PRO: {overview.proUsers} • Blocked:{' '}
                        <span className={overview.blockedUsers > 0 ? 'text-rose-400 font-bold' : ''}>
                          {overview.blockedUsers}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-emerald-500/25 space-y-2">
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>Online Now</span>
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-emerald-400">
                        {overview.onlineNow}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Active &lt;2 min • Offline: {overview.offlineUsers}
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-amber-400/25 space-y-2">
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>PRO Users</span>
                        <Crown className="w-4 h-4 text-amber-400" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-amber-300">
                        {overview.proUsers}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Expiring soon: {overview.expiringSoonPro} • Expired: {overview.expiredPro}
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>Free Users</span>
                        <Users className="w-4 h-4 text-slate-400" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {overview.freeUsers}
                      </div>
                      <div className="text-[11px] text-slate-400">Standard free plan</div>
                    </div>

                    <div
                      onClick={() => setActiveTab('payments')}
                      className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-amber-500/20 hover:border-amber-400/50 cursor-pointer transition-colors space-y-2"
                    >
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>Payment Requests</span>
                        <CreditCard className="w-4 h-4 text-amber-400" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {overview.pendingRequests}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Pending • Revenue: {overview.totalRevenueSom.toLocaleString()} so'm
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>Speaking Sessions</span>
                        <Mic className="w-4 h-4 text-purple-400" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {overview.totalSpeakingSessions}
                      </div>
                      <div className="text-[11px] text-slate-400">Total recorded sessions</div>
                    </div>

                    <div className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>Words Learned</span>
                        <BookOpen className="w-4 h-4 text-emerald-400" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {overview.totalWordsLearned.toLocaleString()}
                      </div>
                      <div className="text-[11px] text-slate-400">Across all learners</div>
                    </div>

                    <div className="p-4 sm:p-5 rounded-2xl bg-[#0d1220] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between text-slate-400 text-[11px] font-bold uppercase tracking-wider">
                        <span>Today Visitors</span>
                        <TrendingUp className="w-4 h-4 text-cyan-400" />
                      </div>
                      <div className="text-2xl sm:text-3xl font-black text-white">
                        {overview.todayVisitors}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Week: {overview.weekActive} • Month: {overview.monthActive}
                      </div>
                    </div>
                  </div>

                  {/* Chart & Activity Row */}
                  <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                    <div className="xl:col-span-2 p-5 rounded-2xl bg-[#0d1220] border border-white/10 space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h2 className="text-base font-black text-white">Daily Active Users</h2>
                          <p className="text-xs text-slate-400">Real database activity over last 7 days</p>
                        </div>
                        <div className="flex gap-3 text-right">
                          <div>
                            <div className="text-[10px] text-slate-400 uppercase font-bold">New Today</div>
                            <div className="text-sm font-black text-emerald-400">+{overview.newUsersToday}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 uppercase font-bold">New Week</div>
                            <div className="text-sm font-black text-amber-300">+{overview.newUsersWeek}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-slate-400 uppercase font-bold">New Month</div>
                            <div className="text-sm font-black text-sky-300">+{overview.newUsersMonth}</div>
                          </div>
                        </div>
                      </div>
                      {renderDailyChart(overview.dailyActiveChart, false)}
                    </div>

                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-white/10 space-y-4">
                      <h2 className="text-base font-black text-white">Recent Activity</h2>
                      {overview.recentActivity.length === 0 ? (
                        <div className="text-xs text-slate-500 py-10 text-center">
                          Hozircha faoliyat qayd etilmagan.
                        </div>
                      ) : (
                        <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                          {overview.recentActivity.map((evt) => (
                            <div
                              key={evt.id}
                              className="p-3 rounded-xl bg-slate-900/70 border border-white/5 flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-100 truncate">
                                  {evt.title}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate">
                                  {evt.subtitle}
                                </div>
                              </div>
                              <span className="text-[10px] text-slate-500 whitespace-nowrap shrink-0">
                                {timeAgo(evt.created_at)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ============ USERS TAB ============ */}
              {activeTab === 'users' && (
                <div className="space-y-4">
                  <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
                    <div className="relative flex-1 max-w-md">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search by Gmail, Name, or User ID..."
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0d1220] border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'free', label: 'Free' },
                          { id: 'pro', label: 'PRO' },
                          { id: 'expired', label: 'Expired PRO' },
                          { id: 'blocked', label: 'Blocked' },
                          { id: 'online', label: 'Online' },
                          { id: 'offline', label: 'Offline' },
                        ] as Array<{ id: UserFilter; label: string }>
                      ).map((f) => (
                        <button
                          key={f.id}
                          onClick={() => setUserFilter(f.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                            userFilter === f.id
                              ? 'bg-amber-400 text-slate-950 border-amber-400'
                              : 'bg-[#0d1220] text-slate-300 border-white/10 hover:border-white/25'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0d1220] border border-white/10 overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[820px]">
                      <thead className="bg-slate-950/60 border-b border-white/10 text-slate-400 uppercase text-[10px] tracking-wider">
                        <tr>
                          <th className="px-4 py-3.5">User</th>
                          <th className="px-4 py-3.5">Email</th>
                          <th className="px-4 py-3.5">Plan</th>
                          <th className="px-4 py-3.5">Status</th>
                          <th className="px-4 py-3.5">Registered</th>
                          <th className="px-4 py-3.5">Last Active</th>
                          <th className="px-4 py-3.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredUsers.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                              Foydalanuvchilar topilmadi.
                            </td>
                          </tr>
                        ) : (
                          filteredUsers.map((u) => (
                            <tr
                              key={u.user_id}
                              onClick={() => openUserDetail(u)}
                              className="hover:bg-slate-900/60 cursor-pointer transition-colors"
                            >
                              <td className="px-4 py-3.5">
                                <div className="flex items-center gap-2.5">
                                  <span
                                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                      u.online_status === 'online'
                                        ? 'bg-emerald-400 shadow-sm shadow-emerald-400'
                                        : u.online_status === 'idle'
                                        ? 'bg-amber-400'
                                        : 'bg-slate-600'
                                    }`}
                                    title={u.online_status || 'offline'}
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-white flex items-center gap-1.5">
                                      <span className="truncate">{u.display_name}</span>
                                      {u.role === 'admin' && (
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-black uppercase">
                                          Admin
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono truncate max-w-[160px]">
                                      {u.user_id}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-slate-300">{u.email}</td>
                              <td className="px-4 py-3.5">
                                {u.is_pro_active ? (
                                  <span className="px-2 py-0.5 rounded-md bg-amber-400/15 text-amber-300 border border-amber-400/30 font-bold text-[10px] uppercase">
                                    PRO
                                  </span>
                                ) : u.is_pro_expired ? (
                                  <span className="px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/20 font-bold text-[10px] uppercase">
                                    Expired
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-400 font-bold text-[10px] uppercase">
                                    Free
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3.5">
                                {u.is_blocked ? (
                                  <span className="text-rose-400 font-bold">Blocked</span>
                                ) : u.online_status === 'online' ? (
                                  <span className="text-emerald-400 font-bold">Online</span>
                                ) : (
                                  <span className="text-slate-400">Active</span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-slate-400">{formatDate(u.created_at)}</td>
                              <td className="px-4 py-3.5 text-slate-400">{timeAgo(u.last_active_at)}</td>
                              <td className="px-4 py-3.5 text-right">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openUserDetail(u);
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-amber-400 hover:text-slate-950 text-slate-200 font-bold text-[11px] transition-colors"
                                >
                                  Manage
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============ PAYMENTS TAB ============ */}
              {activeTab === 'payments' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {(['all', 'pending', 'approved', 'rejected'] as PaymentFilter[]).map((f) => (
                      <button
                        key={f}
                        onClick={() => setPaymentFilter(f)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border capitalize transition-colors ${
                          paymentFilter === f
                            ? 'bg-amber-400 text-slate-950 border-amber-400'
                            : 'bg-[#0d1220] text-slate-300 border-white/10 hover:border-white/25'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>

                  <div className="rounded-2xl bg-[#0d1220] border border-white/10 overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[900px]">
                      <thead className="bg-slate-950/60 border-b border-white/10 text-slate-400 uppercase text-[10px] tracking-wider">
                        <tr>
                          <th className="px-4 py-3.5">User</th>
                          <th className="px-4 py-3.5">Email</th>
                          <th className="px-4 py-3.5">Amount</th>
                          <th className="px-4 py-3.5">Plan</th>
                          <th className="px-4 py-3.5">Receipt</th>
                          <th className="px-4 py-3.5">Date</th>
                          <th className="px-4 py-3.5">Status</th>
                          <th className="px-4 py-3.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredRequests.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-12 text-center text-slate-500">
                              To'lov arizalari topilmadi.
                            </td>
                          </tr>
                        ) : (
                          filteredRequests.map((r) => (
                            <tr key={r.id} className="hover:bg-slate-900/50 transition-colors">
                              <td className="px-4 py-3.5">
                                <div className="font-bold text-white">{r.user_name}</div>
                                <div className="text-[11px] text-slate-400">{r.sender_phone}</div>
                              </td>
                              <td className="px-4 py-3.5 text-slate-300">{r.email}</td>
                              <td className="px-4 py-3.5 font-bold text-amber-300">
                                {r.amount_som.toLocaleString()} so'm
                                <div className="text-[10px] text-slate-400 font-normal uppercase">
                                  {r.payment_method}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 text-slate-300">
                                {r.plan_name || 'PRO'} ({r.duration_days}d)
                              </td>
                              <td className="px-4 py-3.5">
                                {r.has_receipt ? (
                                  <button
                                    onClick={() => openReceipt(r)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300 font-bold text-[11px] hover:bg-sky-500/25"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    View Receipt
                                  </button>
                                ) : (
                                  <span className="text-slate-500 text-[11px]">
                                    {r.transaction_ref || 'No image'}
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-slate-400">
                                {formatDateTime(r.created_at)}
                              </td>
                              <td className="px-4 py-3.5">
                                {r.status === 'pending' && (
                                  <span className="px-2 py-1 rounded-md bg-amber-400/15 text-amber-300 font-bold text-[10px] uppercase">
                                    Pending
                                  </span>
                                )}
                                {r.status === 'approved' && (
                                  <div>
                                    <span className="px-2 py-1 rounded-md bg-emerald-500/15 text-emerald-300 font-bold text-[10px] uppercase">
                                      Approved
                                    </span>
                                    <div className="text-[10px] text-slate-500 mt-1">
                                      By: {r.approved_by || r.reviewed_by || 'Admin'}
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      {formatDate(r.approved_at || r.reviewed_at)}
                                    </div>
                                  </div>
                                )}
                                {r.status === 'rejected' && (
                                  <div>
                                    <span className="px-2 py-1 rounded-md bg-rose-500/15 text-rose-300 font-bold text-[10px] uppercase">
                                      Rejected
                                    </span>
                                    {r.rejection_reason && (
                                      <div className="text-[10px] text-rose-300/80 mt-1 max-w-[160px] truncate" title={r.rejection_reason}>
                                        {r.rejection_reason}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3.5 text-right">
                                {r.status === 'pending' ? (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      onClick={() =>
                                        setApproveModal({
                                          request: r,
                                          days: r.duration_days || overview?.settings.pro_duration_days || 30,
                                        })
                                      }
                                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] inline-flex items-center gap-1"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      Approve
                                    </button>
                                    <button
                                      onClick={() =>
                                        setRejectModal({ request: r, reason: 'Receipt is invalid.' })
                                      }
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-bold text-[11px] inline-flex items-center gap-1"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      Reject
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-500">Reviewed</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============ PRO TAB ============ */}
              {activeTab === 'pro' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-amber-400/25">
                      <div className="text-xs font-bold text-slate-400 uppercase">Active PRO</div>
                      <div className="text-3xl font-black text-amber-300 mt-1">{proActiveUsers.length}</div>
                    </div>
                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-rose-500/25">
                      <div className="text-xs font-bold text-slate-400 uppercase">Expiring Soon (≤3 days)</div>
                      <div className="text-3xl font-black text-rose-400 mt-1">{proExpiringSoonUsers.length}</div>
                    </div>
                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-xs font-bold text-slate-400 uppercase">Expired PRO</div>
                      <div className="text-3xl font-black text-slate-300 mt-1">{proExpiredUsers.length}</div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0d1220] border border-white/10 overflow-x-auto">
                    <div className="px-5 py-3.5 border-b border-white/10 font-bold text-sm text-white">
                      Active & Expired PRO Subscribers
                    </div>
                    <table className="w-full text-left text-xs min-w-[720px]">
                      <thead className="bg-slate-950/60 border-b border-white/10 text-slate-400 uppercase text-[10px]">
                        <tr>
                          <th className="px-4 py-3">User</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3">PRO Started</th>
                          <th className="px-4 py-3">PRO Expires</th>
                          <th className="px-4 py-3 text-right">Quick Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {[...proActiveUsers, ...proExpiredUsers].length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                              Hozircha PRO obunachilar yo'q.
                            </td>
                          </tr>
                        ) : (
                          [...proActiveUsers, ...proExpiredUsers].map((u) => {
                            const left = getDaysRemaining(u.pro_expires_at);
                            return (
                              <tr key={u.user_id} className="hover:bg-slate-900/50">
                                <td className="px-4 py-3.5">
                                  <div className="font-bold text-white">{u.display_name}</div>
                                  <div className="text-[11px] text-slate-400">{u.email}</div>
                                </td>
                                <td className="px-4 py-3.5">
                                  {u.is_pro_expiring_soon ? (
                                    <span className="px-2 py-0.5 rounded bg-amber-400/20 text-amber-300 font-bold text-[10px]">
                                      Expiring ({left}d)
                                    </span>
                                  ) : u.is_pro_active ? (
                                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold text-[10px]">
                                      Active ({left}d left)
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 font-bold text-[10px]">
                                      Expired
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3.5 text-slate-400">{formatDate(u.pro_started_at)}</td>
                                <td className="px-4 py-3.5 text-slate-300">{formatDate(u.pro_expires_at)}</td>
                                <td className="px-4 py-3.5 text-right space-x-2">
                                  <button
                                    onClick={() =>
                                      handleUserAction(
                                        u.user_id,
                                        { actionMode: 'extend', plan: 'pro', durationDaysToAdd: 30 },
                                        'PRO +30 kunga uzaytirildi!'
                                      )
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-bold text-[11px]"
                                  >
                                    +30d
                                  </button>
                                  <button
                                    onClick={() => openUserDetail(u)}
                                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 font-bold text-[11px]"
                                  >
                                    Details
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============ ANALYTICS TAB ============ */}
              {activeTab === 'analytics' && overview && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                    <div className="p-4 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Today Active</div>
                      <div className="text-2xl font-black text-white mt-1">{overview.todayActive}</div>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Week Active</div>
                      <div className="text-2xl font-black text-white mt-1">{overview.weekActive}</div>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">Month Active</div>
                      <div className="text-2xl font-black text-white mt-1">{overview.monthActive}</div>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#0d1220] border border-emerald-500/20">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">New Today</div>
                      <div className="text-2xl font-black text-emerald-400 mt-1">{overview.newUsersToday}</div>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#0d1220] border border-emerald-500/20">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">New Week</div>
                      <div className="text-2xl font-black text-emerald-400 mt-1">{overview.newUsersWeek}</div>
                    </div>
                    <div className="p-4 rounded-2xl bg-[#0d1220] border border-emerald-500/20">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">New Month</div>
                      <div className="text-2xl font-black text-emerald-400 mt-1">{overview.newUsersMonth}</div>
                    </div>
                  </div>

                  <div className="p-6 rounded-2xl bg-[#0d1220] border border-white/10 space-y-4">
                    <div>
                      <h2 className="text-base font-black text-white">7-Day Active Users & Registrations</h2>
                      <p className="text-xs text-slate-400">
                        Ma'lumotlar bevosita real faollik va ro'yxatdan o'tishlardan olinadi.
                      </p>
                    </div>
                    {renderDailyChart(overview.dailyActiveChart, true)}
                  </div>
                </div>
              )}

              {/* ============ SPEAKING TAB ============ */}
              {activeTab === 'speaking' && analytics && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-[11px] font-bold text-slate-400 uppercase">Total Sessions</div>
                      <div className="text-3xl font-black text-white mt-1">
                        {analytics.totalSpeakingSessions}
                      </div>
                    </div>
                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-[11px] font-bold text-slate-400 uppercase">Active Speakers</div>
                      <div className="text-3xl font-black text-purple-300 mt-1">
                        {analytics.activeSpeakersCount}
                      </div>
                    </div>
                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-[11px] font-bold text-slate-400 uppercase">Avg Duration</div>
                      <div className="text-3xl font-black text-amber-300 mt-1">
                        {analytics.averageSpeakingSeconds}s
                      </div>
                    </div>
                    <div className="p-5 rounded-2xl bg-[#0d1220] border border-white/10">
                      <div className="text-[11px] font-bold text-slate-400 uppercase">Avg Score</div>
                      <div className="text-3xl font-black text-emerald-400 mt-1">
                        {analytics.averageSpeakingScore > 0 ? `${analytics.averageSpeakingScore}%` : '—'}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[#0d1220] border border-white/10 overflow-x-auto">
                    <div className="px-5 py-3.5 border-b border-white/10 font-bold text-sm text-white">
                      Recent Speaking Sessions
                    </div>
                    <table className="w-full text-left text-xs min-w-[600px]">
                      <thead className="bg-slate-950/60 border-b border-white/10 text-slate-400 uppercase text-[10px]">
                        <tr>
                          <th className="px-4 py-3">User</th>
                          <th className="px-4 py-3">Topic</th>
                          <th className="px-4 py-3">Duration</th>
                          <th className="px-4 py-3">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {analytics.recentSpeakingSessions.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                              Hozircha speaking sessiyalari yo'q.
                            </td>
                          </tr>
                        ) : (
                          analytics.recentSpeakingSessions.map((s) => (
                            <tr key={s.id}>
                              <td className="px-4 py-3 font-bold text-white">{s.user_name}</td>
                              <td className="px-4 py-3 text-slate-300">{s.topic}</td>
                              <td className="px-4 py-3 text-slate-400">{s.duration_seconds}s</td>
                              <td className="px-4 py-3 text-slate-400">{formatDateTime(s.created_at)}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============ VOCABULARY TAB ============ */}
              {activeTab === 'vocabulary' && analytics && (
                <div className="space-y-6">
                  <div className="p-5 rounded-2xl bg-[#0d1220] border border-white/10 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-slate-400 uppercase">Total Words Learned</div>
                      <div className="text-3xl font-black text-emerald-400 mt-1">
                        {analytics.totalWordsLearned.toLocaleString()}
                      </div>
                    </div>
                    <BookOpen className="w-10 h-10 text-emerald-400/40" />
                  </div>

                  <div className="rounded-2xl bg-[#0d1220] border border-white/10 overflow-x-auto">
                    <div className="px-5 py-3.5 border-b border-white/10 font-bold text-sm text-white">
                      Top Learners
                    </div>
                    <table className="w-full text-left text-xs min-w-[600px]">
                      <thead className="bg-slate-950/60 border-b border-white/10 text-slate-400 uppercase text-[10px]">
                        <tr>
                          <th className="px-4 py-3">#</th>
                          <th className="px-4 py-3">User</th>
                          <th className="px-4 py-3">Plan</th>
                          <th className="px-4 py-3">Words Learned</th>
                          <th className="px-4 py-3">Speaking Sessions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {analytics.topLearners.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                              Foydalanuvchilar ma'lumoti yo'q.
                            </td>
                          </tr>
                        ) : (
                          analytics.topLearners.map((u, idx) => (
                            <tr key={u.user_id}>
                              <td className="px-4 py-3 font-black text-amber-300">{idx + 1}</td>
                              <td className="px-4 py-3">
                                <div className="font-bold text-white">{u.display_name}</div>
                                <div className="text-[11px] text-slate-400">{u.email}</div>
                              </td>
                              <td className="px-4 py-3 uppercase font-bold text-[10px] text-slate-300">
                                {u.plan}
                              </td>
                              <td className="px-4 py-3 font-bold text-emerald-400">
                                {u.words_learned_count}
                              </td>
                              <td className="px-4 py-3 text-slate-300">{u.speaking_sessions_count}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============ AUDIT LOGS TAB ============ */}
              {activeTab === 'audit' && (
                <div className="space-y-4">
                  <div className="relative max-w-md">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter audit logs..."
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0d1220] border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                    />
                  </div>
                  <div className="rounded-2xl bg-[#0d1220] border border-white/10 overflow-x-auto">
                    <table className="w-full text-left text-xs min-w-[760px]">
                      <thead className="bg-slate-950/60 border-b border-white/10 text-slate-400 uppercase text-[10px]">
                        <tr>
                          <th className="px-4 py-3.5">Action</th>
                          <th className="px-4 py-3.5">Admin</th>
                          <th className="px-4 py-3.5">Target User ID</th>
                          <th className="px-4 py-3.5">Details</th>
                          <th className="px-4 py-3.5">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {filteredAuditLogs.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                              Hozircha audit log yozuvlari yo'q.
                            </td>
                          </tr>
                        ) : (
                          filteredAuditLogs.map((log) => (
                            <tr key={log.id} className="hover:bg-slate-900/50">
                              <td className="px-4 py-3 font-bold text-amber-300">{log.action}</td>
                              <td className="px-4 py-3 text-slate-300">{log.admin_email}</td>
                              <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                                {log.target_user_id || '—'}
                              </td>
                              <td className="px-4 py-3 text-slate-300">{log.details}</td>
                              <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                                {formatDateTime(log.created_at)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* ============ SETTINGS TAB ============ */}
              {activeTab === 'settings' && (
                <form
                  onSubmit={handleSaveSettings}
                  className="max-w-2xl p-6 rounded-2xl bg-[#0d1220] border border-white/10 space-y-5"
                >
                  <div>
                    <h2 className="text-lg font-black text-white">Platform Settings</h2>
                    <p className="text-xs text-slate-400">
                      PRO narxi, muddati, bepul speaking limiti va to'lov rekvizitlari.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        PRO Price (so'm)
                      </label>
                      <input
                        type="number"
                        min={1000}
                        value={settingsForm.pro_price_som}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, pro_price_som: Number(e.target.value) })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        PRO Duration (days)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={settingsForm.pro_duration_days}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            pro_duration_days: Number(e.target.value),
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        Free Speaking Limit (min/day)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        value={settingsForm.free_daily_speaking_limit_minutes}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            free_daily_speaking_limit_minutes: Number(e.target.value),
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        Payment Card Number
                      </label>
                      <input
                        type="text"
                        value={settingsForm.payment_card_number}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, payment_card_number: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        Card Holder Name
                      </label>
                      <input
                        type="text"
                        value={settingsForm.payment_card_holder}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, payment_card_holder: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        Payment Phone
                      </label>
                      <input
                        type="text"
                        value={settingsForm.payment_phone}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, payment_phone: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-400 block mb-1">
                        Support Telegram
                      </label>
                      <input
                        type="text"
                        value={settingsForm.support_telegram || ''}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, support_telegram: e.target.value })
                        }
                        placeholder="@vocabai_support"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-400 block mb-1">
                      Payment Instructions
                    </label>
                    <textarea
                      rows={3}
                      value={settingsForm.payment_instructions || ''}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, payment_instructions: e.target.value })
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400/50"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="px-6 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center gap-2 transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    <span>{savingSettings ? 'Saqlanmoqda...' : 'Sozlamalarni saqlash'}</span>
                  </button>
                </form>
              )}
            </>
          )}
        </main>
      </div>

      {/* ============ USER DETAIL & PRO MANAGEMENT MODAL ============ */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md overflow-y-auto">
          <div className="relative w-full max-w-xl rounded-3xl bg-[#0b101d] border border-white/15 p-6 space-y-5 my-8 max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setSelectedUser(null)}
              className="absolute top-4 right-4 p-2 rounded-xl bg-slate-900 border border-white/10 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="space-y-1 pr-10">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    selectedUser.online_status === 'online' ? 'bg-emerald-400' : 'bg-slate-600'
                  }`}
                />
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  User Profile
                </span>
              </div>
              <h3 className="text-xl font-black text-white">{selectedUser.display_name}</h3>
              <p className="text-xs text-slate-400">{selectedUser.email}</p>
              <p className="text-[10px] font-mono text-slate-500">ID: {selectedUser.user_id}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">Plan</div>
                <div className="font-black text-amber-300 mt-0.5 uppercase">
                  {selectedUser.is_pro_active ? 'PRO' : 'FREE'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">Status</div>
                <div
                  className={`font-bold mt-0.5 ${
                    selectedUser.is_blocked ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {selectedUser.is_blocked ? 'Blocked' : 'Active'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">Registered</div>
                <div className="font-semibold text-slate-200 mt-0.5">
                  {formatDate(selectedUser.created_at)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">PRO Started</div>
                <div className="font-semibold text-slate-200 mt-0.5">
                  {formatDate(selectedUser.pro_started_at)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">PRO Expires</div>
                <div className="font-semibold text-slate-200 mt-0.5">
                  {formatDate(selectedUser.pro_expires_at)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">Last Active</div>
                <div className="font-semibold text-slate-200 mt-0.5">
                  {timeAgo(selectedUser.last_active_at)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">Last Login</div>
                <div className="font-semibold text-slate-200 mt-0.5">
                  {formatDate(selectedUser.last_login_at)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">Speaking Sessions</div>
                <div className="font-bold text-purple-300 mt-0.5">
                  {selectedUser.speaking_sessions_count || 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/5">
                <div className="text-[10px] text-slate-500 uppercase">Words Learned</div>
                <div className="font-bold text-emerald-400 mt-0.5">
                  {selectedUser.words_learned_count || 0}
                </div>
              </div>
            </div>

            {/* PRO Management */}
            <div className="p-4 rounded-2xl bg-slate-950/70 border border-amber-400/20 space-y-3">
              <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                <Crown className="w-4 h-4" />
                <span>PRO Management</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[7, 30, 90, 365].map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setProDurationInput(days)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                      proDurationInput === days
                        ? 'bg-amber-400 text-slate-950 border-amber-400'
                        : 'bg-slate-900 text-slate-300 border-white/10'
                    }`}
                  >
                    {days} days
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={proDurationInput}
                  onChange={(e) => setProDurationInput(Number(e.target.value))}
                  className="w-24 px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
                  placeholder="Custom"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={userActionBusy}
                  onClick={() =>
                    handleUserAction(
                      selectedUser.user_id,
                      { plan: 'pro', actionMode: 'activate', durationDaysToAdd: proDurationInput },
                      `PRO ${proDurationInput} kunga faollashtirildi!`
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs"
                >
                  Activate PRO
                </button>
                <button
                  disabled={userActionBusy}
                  onClick={() =>
                    handleUserAction(
                      selectedUser.user_id,
                      { plan: 'pro', actionMode: 'extend', durationDaysToAdd: proDurationInput },
                      `PRO +${proDurationInput} kunga uzaytirildi!`
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-bold text-xs"
                >
                  Extend PRO
                </button>
                {selectedUser.is_pro_active && (
                  <button
                    disabled={userActionBusy}
                    onClick={() =>
                      handleUserAction(
                        selectedUser.user_id,
                        { plan: 'free', actionMode: 'remove' },
                        'PRO obunasi olib tashlandi.'
                      )
                    }
                    className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-bold text-xs"
                  >
                    Remove PRO
                  </button>
                )}
              </div>
            </div>

            {/* Daily Limit & Block */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-white/10 space-y-2.5">
                <div className="text-xs font-bold text-slate-300">Daily Speaking Limit (min)</div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={limitInput}
                    onChange={(e) => setLimitInput(Number(e.target.value))}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
                  />
                  <button
                    disabled={userActionBusy}
                    onClick={() =>
                      handleUserAction(
                        selectedUser.user_id,
                        { daily_speaking_limit: limitInput },
                        `Limit ${limitInput} daqiqaga yangilandi.`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold"
                  >
                    Save
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/70 border border-rose-500/20 space-y-2.5">
                <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                  <Ban className="w-3.5 h-3.5" />
                  <span>Account Access</span>
                </div>
                {!selectedUser.is_blocked ? (
                  <>
                    <input
                      type="text"
                      value={blockReasonInput}
                      onChange={(e) => setBlockReasonInput(e.target.value)}
                      placeholder="Block reason (optional)"
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
                    />
                    <button
                      disabled={userActionBusy || selectedUser.user_id === user?.id}
                      onClick={() =>
                        handleUserAction(
                          selectedUser.user_id,
                          { is_blocked: true, blocked_reason: blockReasonInput || 'Policy violation' },
                          'Foydalanuvchi bloklandi.'
                        )
                      }
                      className="w-full py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white font-black text-xs"
                    >
                      Block User
                    </button>
                  </>
                ) : (
                  <button
                    disabled={userActionBusy}
                    onClick={() =>
                      handleUserAction(
                        selectedUser.user_id,
                        { is_blocked: false, blocked_reason: null },
                        'Foydalanuvchi blokdan chiqarildi.'
                      )
                    }
                    className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
                  >
                    Unblock User
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============ VIEW RECEIPT MODAL (PRIVATE AUTHENTICATED BLOB) ============ */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-md">
          <div className="relative w-full max-w-2xl rounded-3xl bg-[#0b101d] border border-white/15 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-400" />
                  <span>Private Payment Receipt</span>
                </h3>
                <p className="text-xs text-slate-400">
                  {receiptModal.request.user_name} • {receiptModal.request.email} •{' '}
                  {receiptModal.request.amount_som.toLocaleString()} so'm
                </p>
              </div>
              <button
                onClick={closeReceiptModal}
                className="p-2 rounded-xl bg-slate-900 text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="min-h-[260px] max-h-[70vh] rounded-2xl bg-slate-950 border border-white/10 flex items-center justify-center overflow-auto p-2">
              {receiptModal.loading && (
                <div className="text-xs text-slate-400">Chek rasmi yuklanmoqda...</div>
              )}
              {receiptModal.error && (
                <div className="text-xs text-rose-400">{receiptModal.error}</div>
              )}
              {receiptModal.url && (
                <img
                  src={receiptModal.url}
                  alt="Payment receipt"
                  className="max-h-[65vh] rounded-xl object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============ APPROVE CONFIRMATION MODAL ============ */}
      {approveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-3xl bg-[#0b101d] border border-emerald-500/30 p-6 space-y-4">
            <h3 className="text-lg font-black text-white">Activate PRO for this user?</h3>
            <p className="text-xs text-slate-300">
              {approveModal.request.user_name} ({approveModal.request.email}) —{' '}
              {approveModal.request.amount_som.toLocaleString()} so'm
            </p>
            <div>
              <label className="text-[11px] font-bold text-slate-400 block mb-1">
                PRO Duration (days)
              </label>
              <input
                type="number"
                min={1}
                max={3650}
                value={approveModal.days}
                onChange={(e) =>
                  setApproveModal({ ...approveModal, days: Number(e.target.value) })
                }
                className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-white/10 text-sm text-white"
              />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <button
                onClick={() => setApproveModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
              >
                CANCEL
              </button>
              <button
                disabled={reviewBusy}
                onClick={handleConfirmApprove}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
              >
                {reviewBusy ? 'Saving...' : 'YES'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ REJECT MODAL ============ */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-3xl bg-[#0b101d] border border-rose-500/30 p-6 space-y-4">
            <h3 className="text-lg font-black text-white">Reject Payment Request</h3>
            <p className="text-xs text-slate-400">
              {rejectModal.request.user_name} ({rejectModal.request.email})
            </p>
            <div>
              <label className="text-[11px] font-bold text-slate-400 block mb-1">
                Rejection Reason
              </label>
              <textarea
                rows={3}
                value={rejectModal.reason}
                onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
                placeholder="Receipt is invalid."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white"
              />
            </div>
            <div className="flex gap-2 justify-end pt-2">
              <button
                onClick={() => setRejectModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold text-xs"
              >
                CANCEL
              </button>
              <button
                disabled={reviewBusy}
                onClick={handleConfirmReject}
                className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-black text-xs"
              >
                {reviewBusy ? 'Saving...' : 'REJECT'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
