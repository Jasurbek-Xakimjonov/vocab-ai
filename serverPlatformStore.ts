import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type SubscriptionPlan = 'free' | 'pro';
export type UserRole = 'user' | 'admin';
export type UserOnlineStatus = 'online' | 'idle' | 'offline';

export interface UserSubscriptionProfile {
  user_id: string;
  email: string;
  display_name: string;
  plan: SubscriptionPlan;
  role: UserRole;
  created_at: string;
  pro_started_at: string | null;
  pro_expires_at: string | null;
  daily_speaking_limit: number;
  is_blocked: boolean;
  blocked_at?: string | null;
  blocked_reason?: string | null;
  last_active_at?: string | null;
  last_login_at?: string | null;
  speaking_sessions_count?: number;
  words_learned_count?: number;
  online_status?: UserOnlineStatus;
  is_pro_active?: boolean;
  is_pro_expired?: boolean;
  is_pro_expiring_soon?: boolean;
}

export interface PlatformSettings {
  pro_price_som: number;
  pro_duration_days: number;
  free_daily_speaking_limit_minutes: number;
  payment_card_number: string;
  payment_card_holder: string;
  payment_phone: string;
  payment_instructions: string;
  support_telegram: string;
}

export interface SubscriptionPaymentRequest {
  id: string;
  user_id: string;
  email: string;
  user_name: string;
  plan_name: string;
  amount_som: number;
  duration_days: number;
  payment_method: 'card' | 'click' | 'payme' | 'uzum';
  sender_phone: string;
  transaction_ref?: string;
  notes?: string;
  has_receipt?: boolean;
  receipt_path?: string | null;
  receipt_mime?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  rejection_reason?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at: string;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
}

export interface SpeakingUsageStatus {
  usedSecondsToday: number;
  usedMinutesToday: number;
  limitMinutes: number;
  remainingMinutes: number;
  canSpeak: boolean;
  isPro: boolean;
  expiresAt: string | null;
}

export interface AdminAuditLog {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target_user_id: string | null;
  details: string;
  created_at: string;
}

export interface DailyActivityStat {
  date: string;
  label: string;
  activeUsers: number;
  newUsers: number;
}

export interface RecentActivityEvent {
  id: string;
  type: 'register' | 'pro_activated' | 'payment_request' | 'speaking_session' | 'user_blocked' | 'payment_rejected';
  title: string;
  subtitle: string;
  created_at: string;
}

export interface SpeakingSessionRecord {
  id: string;
  user_id: string;
  user_name: string;
  topic: string;
  duration_seconds: number;
  score?: number | null;
  created_at: string;
}

interface PlatformDatabaseState {
  settings: PlatformSettings;
  users: Record<string, UserSubscriptionProfile>;
  payment_requests: SubscriptionPaymentRequest[];
  daily_speaking_usage: Record<string, number>;
  daily_active_users: Record<string, string[]>; // date (YYYY-MM-DD) -> unique user IDs
  audit_logs: AdminAuditLog[];
  recent_events: RecentActivityEvent[];
  speaking_sessions: SpeakingSessionRecord[];
}

const DATA_DIR = path.resolve(__dirname, 'data');
const DB_FILE_PATH = path.resolve(DATA_DIR, 'platform_db.json');
export const RECEIPTS_DIR = path.resolve(DATA_DIR, 'receipts');

const DEFAULT_SETTINGS: PlatformSettings = {
  pro_price_som: 5000,
  pro_duration_days: 30,
  free_daily_speaking_limit_minutes: 10,
  payment_card_number: '8600 4904 1234 5678',
  payment_card_holder: 'VOCABAI EDUCATION MCHJ',
  payment_phone: '+998 90 123 45 67',
  payment_instructions: "Karta raqamiga to'lov qiling, chek rasmini yuklang va telefon raqamingizni qoldiring.",
  support_telegram: '@vocabai_support',
};

const ONLINE_WINDOW_MS = 2 * 60 * 1000; // < 2 min = online
const IDLE_WINDOW_MS = 5 * 60 * 1000; // >= 5 min = offline
const EXPIRING_SOON_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

const ALLOWED_RECEIPT_MIMES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

export function computeOnlineStatus(lastActiveAt?: string | null): UserOnlineStatus {
  if (!lastActiveAt) return 'offline';
  const ts = new Date(lastActiveAt).getTime();
  if (Number.isNaN(ts)) return 'offline';
  const diff = Date.now() - ts;
  if (diff <= ONLINE_WINDOW_MS) return 'online';
  if (diff < IDLE_WINDOW_MS) return 'idle';
  return 'offline';
}

export function enrichUserProfile(user: UserSubscriptionProfile): UserSubscriptionProfile {
  const now = Date.now();
  const expiresMs = user.pro_expires_at ? new Date(user.pro_expires_at).getTime() : null;
  const isProActive = user.plan === 'pro' && (!expiresMs || expiresMs > now);
  const isProExpired = Boolean(expiresMs && expiresMs <= now);
  const isProExpiringSoon = Boolean(isProActive && expiresMs && expiresMs - now <= EXPIRING_SOON_MS);

  return {
    ...user,
    plan: isProActive ? 'pro' : user.plan === 'pro' && isProExpired ? 'free' : user.plan,
    online_status: computeOnlineStatus(user.last_active_at),
    is_pro_active: isProActive,
    is_pro_expired: isProExpired,
    is_pro_expiring_soon: isProExpiringSoon,
    speaking_sessions_count: user.speaking_sessions_count || 0,
    words_learned_count: user.words_learned_count || 0,
  };
}

export function buildDailyChart(
  dailyActiveUsers: Record<string, string[]>,
  users: Array<{ created_at: string }>
): DailyActivityStat[] {
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const chart: DailyActivityStat[] = [];
  const today = new Date();

  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const dateKey = d.toISOString().split('T')[0];
    const label = dayNames[d.getUTCDay()];
    const activeSet = new Set(dailyActiveUsers[dateKey] || []);
    const newCount = users.filter((u) => (u.created_at || '').startsWith(dateKey)).length;

    chart.push({
      date: dateKey,
      label,
      activeUsers: activeSet.size,
      newUsers: newCount,
    });
  }

  return chart;
}

class PlatformStore {
  private state: PlatformDatabaseState;

  constructor() {
    this.ensureDirs();
    this.state = this.loadState();
  }

  private ensureDirs() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(RECEIPTS_DIR)) {
      fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
    }
  }

  private loadState(): PlatformDatabaseState {
    try {
      if (fs.existsSync(DB_FILE_PATH)) {
        const raw = fs.readFileSync(DB_FILE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
          users: parsed.users || {},
          payment_requests: parsed.payment_requests || [],
          daily_speaking_usage: parsed.daily_speaking_usage || {},
          daily_active_users: parsed.daily_active_users || {},
          audit_logs: parsed.audit_logs || [],
          recent_events: parsed.recent_events || [],
          speaking_sessions: parsed.speaking_sessions || [],
        };
      }
    } catch (e) {
      console.warn('Failed to load platform_db.json, initializing defaults:', e);
    }

    return {
      settings: { ...DEFAULT_SETTINGS },
      users: {},
      payment_requests: [],
      daily_speaking_usage: {},
      daily_active_users: {},
      audit_logs: [],
      recent_events: [],
      speaking_sessions: [],
    };
  }

  private saveState(): void {
    try {
      this.ensureDirs();
      fs.writeFileSync(DB_FILE_PATH, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch (e) {
      console.error('Failed to write platform_db.json:', e);
    }
  }

  private getTodayDate(): string {
    return new Date().toISOString().split('T')[0];
  }

  private getTodayKey(userId: string): string {
    return `${userId}_${this.getTodayDate()}`;
  }

  private pushRecentEvent(event: Omit<RecentActivityEvent, 'id' | 'created_at'>): void {
    this.state.recent_events.unshift({
      id: `evt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      created_at: new Date().toISOString(),
      ...event,
    });
    if (this.state.recent_events.length > 100) {
      this.state.recent_events = this.state.recent_events.slice(0, 100);
    }
  }

  // Audit Log
  public addAuditLog(entry: {
    admin_id: string;
    admin_email: string;
    action: string;
    target_user_id: string | null;
    details: string;
  }): AdminAuditLog {
    const log: AdminAuditLog = {
      id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      admin_id: entry.admin_id,
      admin_email: entry.admin_email,
      action: entry.action,
      target_user_id: entry.target_user_id,
      details: entry.details,
      created_at: new Date().toISOString(),
    };
    this.state.audit_logs.unshift(log);
    if (this.state.audit_logs.length > 500) {
      this.state.audit_logs = this.state.audit_logs.slice(0, 500);
    }
    this.saveState();
    return log;
  }

  public getAuditLogs(): AdminAuditLog[] {
    return [...this.state.audit_logs];
  }

  // Settings
  public getSettings(): PlatformSettings {
    return { ...this.state.settings };
  }

  public updateSettings(partial: Partial<PlatformSettings>): PlatformSettings {
    const nextPrice = partial.pro_price_som !== undefined ? Number(partial.pro_price_som) : this.state.settings.pro_price_som;
    const nextDuration = partial.pro_duration_days !== undefined ? Number(partial.pro_duration_days) : this.state.settings.pro_duration_days;
    const nextLimit =
      partial.free_daily_speaking_limit_minutes !== undefined
        ? Number(partial.free_daily_speaking_limit_minutes)
        : this.state.settings.free_daily_speaking_limit_minutes;

    this.state.settings = {
      ...this.state.settings,
      ...(partial.payment_card_number !== undefined ? { payment_card_number: String(partial.payment_card_number).trim() } : {}),
      ...(partial.payment_card_holder !== undefined ? { payment_card_holder: String(partial.payment_card_holder).trim() } : {}),
      ...(partial.payment_phone !== undefined ? { payment_phone: String(partial.payment_phone).trim() } : {}),
      ...(partial.payment_instructions !== undefined ? { payment_instructions: String(partial.payment_instructions).trim() } : {}),
      ...(partial.support_telegram !== undefined ? { support_telegram: String(partial.support_telegram).trim() } : {}),
      pro_price_som: Number.isFinite(nextPrice) ? Math.max(1000, nextPrice) : this.state.settings.pro_price_som,
      pro_duration_days: Number.isFinite(nextDuration) ? Math.max(1, Math.min(3650, Math.round(nextDuration))) : this.state.settings.pro_duration_days,
      free_daily_speaking_limit_minutes: Number.isFinite(nextLimit) ? Math.max(1, Math.min(1440, Math.round(nextLimit))) : this.state.settings.free_daily_speaking_limit_minutes,
    };
    this.saveState();
    return this.getSettings();
  }

  // User Profile (strict auto-expiration, NO auto-admin heuristics)
  public getUser(userId: string): UserSubscriptionProfile | null {
    const user = this.state.users[userId];
    if (!user) return null;

    if (user.plan === 'pro' && user.pro_expires_at) {
      const expires = new Date(user.pro_expires_at).getTime();
      if (Date.now() > expires) {
        user.plan = 'free';
        this.saveState();
      }
    }

    return enrichUserProfile(user);
  }

  public isEnvAdminEmail(email?: string | null): boolean {
    const configured = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (!configured || !email) return false;
    const allowList = configured.split(',').map((e) => e.trim()).filter(Boolean);
    return allowList.includes(email.trim().toLowerCase());
  }

  public upsertUser(
    userId: string,
    email: string,
    displayName?: string,
    opts?: { recordLogin?: boolean; forcedRole?: UserRole }
  ): UserSubscriptionProfile {
    const nowIso = new Date().toISOString();
    let existing = this.state.users[userId];

    if (!existing) {
      const role: UserRole =
        opts?.forcedRole || (this.isEnvAdminEmail(email) ? 'admin' : 'user');

      existing = {
        user_id: userId,
        email,
        display_name: displayName || email.split('@')[0],
        plan: 'free',
        role,
        created_at: nowIso,
        pro_started_at: null,
        pro_expires_at: null,
        daily_speaking_limit: this.state.settings.free_daily_speaking_limit_minutes,
        is_blocked: false,
        blocked_at: null,
        blocked_reason: null,
        last_active_at: nowIso,
        last_login_at: nowIso,
        speaking_sessions_count: 0,
        words_learned_count: 0,
      };
      this.state.users[userId] = existing;
      this.pushRecentEvent({
        type: 'register',
        title: `Yangi foydalanuvchi: ${existing.display_name}`,
        subtitle: email,
      });
      this.recordDailyActive(userId);
      this.saveState();
    } else {
      let changed = false;
      if (displayName && existing.display_name !== displayName) {
        existing.display_name = displayName;
        changed = true;
      }
      if (email && existing.email !== email) {
        existing.email = email;
        changed = true;
      }
      if (opts?.forcedRole && existing.role !== opts.forcedRole) {
        existing.role = opts.forcedRole;
        changed = true;
      } else if (this.isEnvAdminEmail(email) && existing.role !== 'admin') {
        existing.role = 'admin';
        changed = true;
      }
      if (opts?.recordLogin) {
        existing.last_login_at = nowIso;
        existing.last_active_at = nowIso;
        this.recordDailyActive(userId);
        changed = true;
      }
      if (changed) {
        this.state.users[userId] = existing;
        this.saveState();
      }
    }

    return this.getUser(userId)!;
  }

  public recordDailyActive(userId: string): void {
    const today = this.getTodayDate();
    if (!this.state.daily_active_users[today]) {
      this.state.daily_active_users[today] = [];
    }
    if (!this.state.daily_active_users[today].includes(userId)) {
      this.state.daily_active_users[today].push(userId);
    }
  }

  public recordHeartbeat(userId: string, email: string, displayName?: string, isLogin?: boolean): UserSubscriptionProfile {
    const user = this.upsertUser(userId, email, displayName, { recordLogin: isLogin });
    const raw = this.state.users[userId];
    if (raw) {
      const nowIso = new Date().toISOString();
      raw.last_active_at = nowIso;
      if (isLogin) raw.last_login_at = nowIso;
      this.recordDailyActive(userId);
      this.saveState();
      return enrichUserProfile(raw);
    }
    return user;
  }

  public recordSpeakingSession(userId: string, topic: string, durationSeconds: number, score?: number): void {
    const raw = this.state.users[userId];
    const nowIso = new Date().toISOString();
    if (raw) {
      raw.speaking_sessions_count = (raw.speaking_sessions_count || 0) + 1;
      raw.last_active_at = nowIso;
    }
    this.recordDailyActive(userId);
    this.state.speaking_sessions.unshift({
      id: `spk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      user_id: userId,
      user_name: raw?.display_name || userId.slice(0, 8),
      topic: topic.slice(0, 100) || 'Free Speaking',
      duration_seconds: Math.max(0, Math.round(durationSeconds || 0)),
      score: typeof score === 'number' && Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null,
      created_at: nowIso,
    });
    if (this.state.speaking_sessions.length > 200) {
      this.state.speaking_sessions = this.state.speaking_sessions.slice(0, 200);
    }
    this.pushRecentEvent({
      type: 'speaking_session',
      title: `Speaking sessiyasi: ${raw?.display_name || 'Foydalanuvchi'}`,
      subtitle: topic.slice(0, 60) || 'AI Speaking',
    });
    this.saveState();
  }

  public syncWordsLearned(userId: string, count: number): void {
    const raw = this.state.users[userId];
    if (!raw) return;
    const safeCount = Math.max(0, Math.min(100000, Math.floor(Number(count) || 0)));
    raw.words_learned_count = safeCount;
    raw.last_active_at = new Date().toISOString();
    this.recordDailyActive(userId);
    this.saveState();
  }

  public updateUser(
    userId: string,
    updates: {
      plan?: SubscriptionPlan;
      role?: UserRole;
      is_blocked?: boolean;
      blocked_reason?: string | null;
      durationDaysToAdd?: number;
      daily_speaking_limit?: number;
      pro_expires_at?: string | null;
      actionMode?: 'activate' | 'extend' | 'remove';
    }
  ): UserSubscriptionProfile | null {
    const user = this.state.users[userId];
    if (!user) return null;

    const now = new Date();

    if (updates.actionMode === 'remove' || updates.plan === 'free') {
      user.plan = 'free';
      user.pro_expires_at = null;
    } else if (updates.actionMode === 'activate' || updates.actionMode === 'extend' || updates.plan === 'pro') {
      user.plan = 'pro';
      const days = Math.max(1, Math.min(3650, Math.round(Number(updates.durationDaysToAdd) || this.state.settings.pro_duration_days)));
      let baseDate = now;
      if (updates.actionMode !== 'activate' && user.pro_expires_at && new Date(user.pro_expires_at) > now) {
        baseDate = new Date(user.pro_expires_at);
      }
      if (!user.pro_started_at || updates.actionMode === 'activate') {
        user.pro_started_at = now.toISOString();
      }
      user.pro_expires_at = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
      this.pushRecentEvent({
        type: 'pro_activated',
        title: `PRO faollashtirildi: ${user.display_name}`,
        subtitle: `${days} kun (${user.email})`,
      });
    }

    if (updates.role !== undefined && (updates.role === 'user' || updates.role === 'admin')) {
      user.role = updates.role;
    }

    if (updates.is_blocked !== undefined) {
      user.is_blocked = Boolean(updates.is_blocked);
      if (user.is_blocked) {
        user.blocked_at = now.toISOString();
        user.blocked_reason = updates.blocked_reason ? String(updates.blocked_reason).slice(0, 300) : null;
        this.pushRecentEvent({
          type: 'user_blocked',
          title: `Foydalanuvchi bloklandi: ${user.display_name}`,
          subtitle: user.blocked_reason || user.email,
        });
      } else {
        user.blocked_at = null;
        user.blocked_reason = null;
      }
    }

    if (updates.daily_speaking_limit !== undefined) {
      const limit = Number(updates.daily_speaking_limit);
      if (Number.isFinite(limit)) {
        user.daily_speaking_limit = Math.max(1, Math.min(1440, Math.round(limit)));
      }
    }

    if (updates.pro_expires_at !== undefined && updates.plan === undefined && !updates.actionMode) {
      user.pro_expires_at = updates.pro_expires_at;
    }

    this.state.users[userId] = user;
    this.saveState();
    return enrichUserProfile(user);
  }

  public getAllUsers(): UserSubscriptionProfile[] {
    const list: UserSubscriptionProfile[] = [];
    for (const id of Object.keys(this.state.users)) {
      const u = this.getUser(id);
      if (u) list.push(u);
    }
    return list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  // Private Receipt File Handling (never publicly served)
  public saveReceiptImage(userId: string, dataUrl: string): { filename: string; mime: string } {
    this.ensureDirs();
    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      throw new Error("Chek rasmi faqat JPG, PNG yoki WEBP formatida bo'lishi kerak.");
    }
    const mime = match[1].toLowerCase();
    const ext = ALLOWED_RECEIPT_MIMES[mime];
    if (!ext) {
      throw new Error("Ruxsat etilmagan rasm formati.");
    }
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buffer.length > 5 * 1024 * 1024) {
      throw new Error("Chek rasmi 5 MB dan oshmasligi kerak.");
    }
    const safeUserPrefix = userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'user';
    const filename = `${safeUserPrefix}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
    const resolved = path.resolve(RECEIPTS_DIR, filename);
    if (!resolved.startsWith(RECEIPTS_DIR + path.sep)) {
      throw new Error("Invalid receipt file path.");
    }
    fs.writeFileSync(resolved, buffer);
    return { filename, mime: mime === 'image/jpg' ? 'image/jpeg' : mime };
  }

  public resolveReceiptFile(filename?: string | null): string | null {
    if (!filename || typeof filename !== 'string') return null;
    if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
      return null;
    }
    const resolved = path.resolve(RECEIPTS_DIR, filename);
    if (!resolved.startsWith(RECEIPTS_DIR + path.sep)) return null;
    if (!fs.existsSync(resolved)) return null;
    return resolved;
  }

  // Payment Requests
  public addPaymentRequest(req: {
    userId: string;
    email: string;
    userName: string;
    paymentMethod: 'card' | 'click' | 'payme' | 'uzum';
    senderPhone: string;
    transactionRef?: string;
    notes?: string;
    receiptDataUrl?: string;
  }): SubscriptionPaymentRequest {
    let receiptPath: string | null = null;
    let receiptMime: string | null = null;

    if (req.receiptDataUrl) {
      const saved = this.saveReceiptImage(req.userId, req.receiptDataUrl);
      receiptPath = saved.filename;
      receiptMime = saved.mime;
    }

    const newReq: SubscriptionPaymentRequest = {
      id: `req_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      user_id: req.userId,
      email: req.email,
      user_name: req.userName,
      plan_name: 'PRO',
      amount_som: this.state.settings.pro_price_som,
      duration_days: this.state.settings.pro_duration_days,
      payment_method: req.paymentMethod,
      sender_phone: req.senderPhone,
      transaction_ref: req.transactionRef,
      notes: req.notes,
      has_receipt: Boolean(receiptPath),
      receipt_path: receiptPath,
      receipt_mime: receiptMime,
      status: 'pending',
      rejection_reason: null,
      approved_by: null,
      approved_at: null,
      created_at: new Date().toISOString(),
      reviewed_at: null,
      reviewed_by: null,
    };

    this.state.payment_requests.unshift(newReq);
    this.pushRecentEvent({
      type: 'payment_request',
      title: `Yangi to'lov arizasi: ${req.userName}`,
      subtitle: `${newReq.amount_som.toLocaleString()} so'm (${req.paymentMethod.toUpperCase()})`,
    });
    this.saveState();
    return { ...newReq };
  }

  public getPaymentRequests(): SubscriptionPaymentRequest[] {
    return this.state.payment_requests.map((r) => ({
      ...r,
      has_receipt: Boolean(r.receipt_path),
    }));
  }

  public getPaymentRequestById(requestId: string): SubscriptionPaymentRequest | null {
    return this.state.payment_requests.find((r) => r.id === requestId) || null;
  }

  public reviewPaymentRequest(
    requestId: string,
    status: 'approved' | 'rejected',
    reviewedBy: string,
    options?: { customDays?: number; rejectionReason?: string }
  ): { success: boolean; request?: SubscriptionPaymentRequest; user?: UserSubscriptionProfile } {
    const req = this.state.payment_requests.find((r) => r.id === requestId);
    if (!req) return { success: false };

    const nowIso = new Date().toISOString();
    req.status = status;
    req.reviewed_at = nowIso;
    req.reviewed_by = reviewedBy;

    let updatedUser: UserSubscriptionProfile | null = null;

    if (status === 'approved') {
      const days = Math.max(1, Math.min(3650, Math.round(Number(options?.customDays) || req.duration_days || this.state.settings.pro_duration_days)));
      req.approved_by = reviewedBy;
      req.approved_at = nowIso;
      req.rejection_reason = null;

      // Ensure user exists in local store before activating PRO
      if (!this.state.users[req.user_id]) {
        this.upsertUser(req.user_id, req.email, req.user_name);
      }
      updatedUser = this.updateUser(req.user_id, {
        plan: 'pro',
        actionMode: 'extend',
        durationDaysToAdd: days,
      });
    } else {
      req.rejection_reason = options?.rejectionReason ? String(options.rejectionReason).trim().slice(0, 500) : 'Receipt is invalid.';
      this.pushRecentEvent({
        type: 'payment_rejected',
        title: `To'lov rad etildi: ${req.user_name}`,
        subtitle: req.rejection_reason,
      });
    }

    this.saveState();
    return { success: true, request: { ...req, has_receipt: Boolean(req.receipt_path) }, user: updatedUser || undefined };
  }

  // Speaking Usage Tracking
  public getSpeakingUsage(userId: string): SpeakingUsageStatus {
    const user = this.getUser(userId);
    const isPro = Boolean(user?.is_pro_active);
    const limitMinutes = user ? user.daily_speaking_limit : this.state.settings.free_daily_speaking_limit_minutes;

    const usageKey = this.getTodayKey(userId);
    const usedSeconds = this.state.daily_speaking_usage[usageKey] || 0;
    const usedMinutes = Math.floor(usedSeconds / 60);

    const remainingMinutes = isPro ? 9999 : Math.max(0, limitMinutes - usedMinutes);
    const canSpeak = isPro || remainingMinutes > 0;

    return {
      usedSecondsToday: usedSeconds,
      usedMinutesToday: usedMinutes,
      limitMinutes,
      remainingMinutes,
      canSpeak,
      isPro,
      expiresAt: user?.pro_expires_at || null,
    };
  }

  public incrementSpeakingUsage(userId: string, secondsToAdd: number): SpeakingUsageStatus {
    const usageKey = this.getTodayKey(userId);
    const currentSeconds = this.state.daily_speaking_usage[usageKey] || 0;
    this.state.daily_speaking_usage[usageKey] = currentSeconds + Math.max(0, Math.min(3600, Math.round(secondsToAdd)));
    const user = this.state.users[userId];
    if (user) {
      user.last_active_at = new Date().toISOString();
      this.recordDailyActive(userId);
    }
    this.saveState();
    return this.getSpeakingUsage(userId);
  }

  // Admin Overview (100% real computed values, zero fake numbers)
  public getAdminOverview() {
    const users = this.getAllUsers();
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
    const monthAgo = now - 30 * 24 * 60 * 60 * 1000;
    const todayKey = this.getTodayDate();

    const onlineNow = users.filter((u) => u.online_status === 'online').length;
    const offlineUsers = users.filter((u) => u.online_status === 'offline').length;
    const proUsers = users.filter((u) => u.is_pro_active).length;
    const expiringSoonPro = users.filter((u) => u.is_pro_expiring_soon).length;
    const expiredPro = users.filter((u) => u.is_pro_expired).length;
    const freeUsers = users.length - proUsers;
    const blockedUsers = users.filter((u) => u.is_blocked).length;

    const requests = this.getPaymentRequests();
    const pendingRequests = requests.filter((r) => r.status === 'pending').length;
    const approvedRequests = requests.filter((r) => r.status === 'approved').length;
    const rejectedRequests = requests.filter((r) => r.status === 'rejected').length;
    const totalRevenueSom = requests
      .filter((r) => r.status === 'approved')
      .reduce((sum, r) => sum + (Number(r.amount_som) || 0), 0);

    const totalSpeakingSessions = Math.max(
      this.state.speaking_sessions.length,
      users.reduce((sum, u) => sum + (u.speaking_sessions_count || 0), 0)
    );
    const totalWordsLearned = users.reduce((sum, u) => sum + (u.words_learned_count || 0), 0);

    const todayActiveIds = new Set(this.state.daily_active_users[todayKey] || []);
    const todayActive = Math.max(
      todayActiveIds.size,
      users.filter((u) => u.last_active_at && new Date(u.last_active_at).getTime() >= dayAgo).length
    );
    const weekActive = users.filter((u) => u.last_active_at && new Date(u.last_active_at).getTime() >= weekAgo).length;
    const monthActive = users.filter((u) => u.last_active_at && new Date(u.last_active_at).getTime() >= monthAgo).length;

    const newUsersToday = users.filter((u) => new Date(u.created_at).getTime() >= dayAgo).length;
    const newUsersWeek = users.filter((u) => new Date(u.created_at).getTime() >= weekAgo).length;
    const newUsersMonth = users.filter((u) => new Date(u.created_at).getTime() >= monthAgo).length;

    return {
      totalUsers: users.length,
      onlineNow,
      offlineUsers,
      proUsers,
      expiringSoonPro,
      expiredPro,
      freeUsers,
      blockedUsers,
      pendingRequests,
      approvedRequests,
      rejectedRequests,
      totalRevenueSom,
      totalSpeakingSessions,
      totalWordsLearned,
      todayVisitors: todayActive,
      todayActive,
      weekActive,
      monthActive,
      newUsersToday,
      newUsersWeek,
      newUsersMonth,
      dailyActiveChart: buildDailyChart(this.state.daily_active_users, users),
      recentActivity: this.state.recent_events.slice(0, 15),
      settings: this.getSettings(),
      dataSource: 'local' as const,
      serverTime: new Date().toISOString(),
    };
  }

  public getAdminAnalytics() {
    const users = this.getAllUsers();
    const sessions = [...this.state.speaking_sessions];
    const totalSpeakingSessions = Math.max(
      sessions.length,
      users.reduce((sum, u) => sum + (u.speaking_sessions_count || 0), 0)
    );
    const totalDuration = sessions.reduce((sum, s) => sum + (s.duration_seconds || 0), 0);
    const scoredSessions = sessions.filter((s) => typeof s.score === 'number');
    const avgScore =
      scoredSessions.length > 0
        ? Math.round(scoredSessions.reduce((sum, s) => sum + (s.score || 0), 0) / scoredSessions.length)
        : 0;
    const activeSpeakersCount = new Set(
      users.filter((u) => (u.speaking_sessions_count || 0) > 0).map((u) => u.user_id)
    ).size;

    const topLearners = [...users]
      .sort((a, b) => (b.words_learned_count || 0) - (a.words_learned_count || 0))
      .slice(0, 10)
      .map((u) => ({
        user_id: u.user_id,
        display_name: u.display_name,
        email: u.email,
        words_learned_count: u.words_learned_count || 0,
        speaking_sessions_count: u.speaking_sessions_count || 0,
        plan: u.plan,
      }));

    return {
      dailyChart: buildDailyChart(this.state.daily_active_users, users),
      totalSpeakingSessions,
      averageSpeakingSeconds: sessions.length > 0 ? Math.round(totalDuration / sessions.length) : 0,
      averageSpeakingScore: avgScore,
      activeSpeakersCount,
      recentSpeakingSessions: sessions.slice(0, 30),
      totalWordsLearned: users.reduce((sum, u) => sum + (u.words_learned_count || 0), 0),
      topLearners,
      dataSource: 'local' as const,
    };
  }
}

export const platformStore = new PlatformStore();
