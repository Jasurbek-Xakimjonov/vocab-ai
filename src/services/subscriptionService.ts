import {
  PlatformSettings,
  UserSubscriptionProfile,
  SubscriptionPaymentRequest,
  SpeakingUsageStatus,
  AdminOverviewData,
  AdminAnalyticsData,
  AdminAuditLog,
} from '../types/subscription';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

async function getAuthHeaders(includeJson = true): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    if (isSupabaseConfigured()) {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
  } catch {
    // No active Supabase session token available
  }
  return headers;
}

export const SubscriptionService = {
  // Get public settings & price
  async getConfig(): Promise<PlatformSettings> {
    try {
      const res = await fetch('/api/subscription/config');
      if (res.ok) {
        const data = await res.json();
        return data.settings;
      }
    } catch (e) {
      console.warn('Failed to load subscription config:', e);
    }
    return {
      pro_price_som: 5000,
      pro_duration_days: 30,
      free_daily_speaking_limit_minutes: 10,
      payment_card_number: '8600 4904 1234 5678',
      payment_card_holder: 'VOCABAI EDUCATION MCHJ',
      payment_phone: '+998 90 123 45 67',
      payment_instructions:
        "Karta raqamiga to'lov qiling, chek rasmini yuklang va telefon raqamingizni qoldiring.",
      support_telegram: '@vocabai_support',
    };
  },

  // Authoritative user profile verification (NEVER infers admin from email on client)
  async fetchProfile(
    userId: string,
    email: string,
    displayName?: string,
    opts?: { isLogin?: boolean }
  ): Promise<{ profile: UserSubscriptionProfile; usage: SpeakingUsageStatus; blockedError?: string }> {
    try {
      const headers = await getAuthHeaders(true);
      if (headers['Authorization']) {
        const res = await fetch('/api/subscription/profile', {
          method: 'POST',
          headers,
          body: JSON.stringify({ displayName, isLogin: Boolean(opts?.isLogin) }),
        });

        const data = await res.json().catch(() => null);
        if (res.ok && data?.profile) {
          return {
            profile: data.profile,
            usage: data.usage,
          };
        }
        if (res.status === 403 && data?.isBlocked) {
          return {
            profile: data.profile || {
              user_id: userId,
              email,
              display_name: displayName || email.split('@')[0],
              plan: 'free',
              role: 'user',
              created_at: new Date().toISOString(),
              pro_started_at: null,
              pro_expires_at: null,
              daily_speaking_limit: 10,
              is_blocked: true,
            },
            usage: {
              usedSecondsToday: 0,
              usedMinutesToday: 0,
              limitMinutes: 10,
              remainingMinutes: 0,
              canSpeak: false,
              isPro: false,
              expiresAt: null,
            },
            blockedError: data.error || 'Your account has been blocked.',
          };
        }
      }
    } catch (e) {
      console.warn('Subscription fetchProfile fallback:', e);
    }

    // Safe non-privileged fallback
    const fallbackProfile: UserSubscriptionProfile = {
      user_id: userId,
      email,
      display_name: displayName || email.split('@')[0],
      plan: 'free',
      role: 'user',
      created_at: new Date().toISOString(),
      pro_started_at: null,
      pro_expires_at: null,
      daily_speaking_limit: 10,
      is_blocked: false,
    };

    const fallbackUsage: SpeakingUsageStatus = {
      usedSecondsToday: 0,
      usedMinutesToday: 0,
      limitMinutes: 10,
      remainingMinutes: 10,
      canSpeak: true,
      isPro: false,
      expiresAt: null,
    };

    return { profile: fallbackProfile, usage: fallbackUsage };
  },

  // Real activity heartbeat
  async sendHeartbeat(params?: { isLogin?: boolean; wordsLearnedCount?: number }): Promise<{
    ok: boolean;
    isBlocked?: boolean;
  }> {
    try {
      const headers = await getAuthHeaders(true);
      if (!headers['Authorization']) return { ok: false };
      const res = await fetch('/api/activity/heartbeat', {
        method: 'POST',
        headers,
        body: JSON.stringify(params || {}),
      });
      if (res.status === 403) {
        const data = await res.json().catch(() => null);
        if (data?.isBlocked) return { ok: false, isBlocked: true };
      }
      return { ok: res.ok };
    } catch {
      return { ok: false };
    }
  },

  // Sync learning event (speaking session / words learned)
  async recordActivityEvent(params: {
    type: 'speaking_session' | 'words_learned';
    topic?: string;
    durationSeconds?: number;
    score?: number;
    wordsLearnedCount?: number;
  }): Promise<void> {
    try {
      const headers = await getAuthHeaders(true);
      if (!headers['Authorization']) return;
      await fetch('/api/activity/event', {
        method: 'POST',
        headers,
        body: JSON.stringify(params),
      });
    } catch {
      // Non-blocking telemetry sync
    }
  },

  // Submit payment request (supports optional receipt image Data URL)
  async submitPaymentRequest(params: {
    userName: string;
    paymentMethod: 'card' | 'click' | 'payme' | 'uzum';
    senderPhone: string;
    transactionRef?: string;
    notes?: string;
    receiptDataUrl?: string;
  }): Promise<{ success: boolean; message: string; request?: SubscriptionPaymentRequest }> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/subscription/request', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "To'lov arizasini yuborishda xatolik yuz berdi");
    }
    return data;
  },

  // Get authenticated user's payment requests
  async getMyRequests(): Promise<SubscriptionPaymentRequest[]> {
    try {
      const headers = await getAuthHeaders(false);
      if (!headers['Authorization']) return [];
      const res = await fetch('/api/subscription/my-requests', { headers });
      if (res.ok) {
        const data = await res.json();
        return data.requests || [];
      }
    } catch (e) {
      console.warn('Failed to load my requests:', e);
    }
    return [];
  },

  // Get authenticated user's speaking usage
  async getSpeakingUsage(): Promise<SpeakingUsageStatus> {
    try {
      const headers = await getAuthHeaders(false);
      if (headers['Authorization']) {
        const res = await fetch('/api/subscription/speaking-usage', { headers });
        if (res.ok) {
          const data = await res.json();
          return data.usage;
        }
      }
    } catch (e) {
      console.warn('Failed to get speaking usage:', e);
    }
    return {
      usedSecondsToday: 0,
      usedMinutesToday: 0,
      limitMinutes: 10,
      remainingMinutes: 10,
      canSpeak: true,
      isPro: false,
      expiresAt: null,
    };
  },

  // Increment usage
  async incrementUsage(seconds: number): Promise<SpeakingUsageStatus | null> {
    try {
      const headers = await getAuthHeaders(true);
      if (!headers['Authorization']) return null;
      const res = await fetch('/api/subscription/speaking-usage/increment', {
        method: 'POST',
        headers,
        body: JSON.stringify({ seconds }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.usage;
      }
    } catch (e) {
      console.warn('Failed to increment speaking usage:', e);
    }
    return null;
  },

  // Admin: Get overview stats
  async getAdminOverview(): Promise<AdminOverviewData> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/admin/overview', { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Admin statistikani olishda xatolik');
    return data as AdminOverviewData;
  },

  // Admin: Get all users
  async getAdminUsers(): Promise<{ users: UserSubscriptionProfile[]; dataSource: 'supabase' | 'local' }> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/admin/users', { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Foydalanuvchilarni olishda xatolik');
    return { users: data.users || [], dataSource: data.dataSource || 'local' };
  },

  // Admin: Update user
  async adminUpdateUser(
    userId: string,
    updates: {
      plan?: 'free' | 'pro';
      role?: 'user' | 'admin';
      is_blocked?: boolean;
      blocked_reason?: string | null;
      durationDaysToAdd?: number;
      daily_speaking_limit?: number;
      pro_expires_at?: string | null;
      actionMode?: 'activate' | 'extend' | 'remove';
    }
  ): Promise<UserSubscriptionProfile> {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/update`, {
      method: 'POST',
      headers,
      body: JSON.stringify(updates),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Foydalanuvchini yangilashda xatolik');
    return data.user;
  },

  // Admin: Get all payment requests
  async getAdminRequests(): Promise<SubscriptionPaymentRequest[]> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/admin/requests', { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Arizalarni olishda xatolik');
    return data.requests || [];
  },

  // Admin: Fetch private receipt image securely as a temporary Blob URL
  async fetchAdminReceiptUrl(requestId: string): Promise<string> {
    const headers = await getAuthHeaders(false);
    const res = await fetch(`/api/admin/requests/${encodeURIComponent(requestId)}/receipt`, {
      headers,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Chek rasmini yuklab bo\'lmadi.');
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  },

  // Admin: Review request
  async adminReviewRequest(
    requestId: string,
    status: 'approved' | 'rejected',
    options?: { durationDays?: number; rejectionReason?: string }
  ) {
    const headers = await getAuthHeaders(true);
    const res = await fetch(`/api/admin/requests/${encodeURIComponent(requestId)}/review`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        status,
        durationDays: options?.durationDays ?? 30,
        rejectionReason: options?.rejectionReason,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Arizani tasdiqlashda xatolik');
    return data;
  },

  // Admin: Analytics
  async getAdminAnalytics(): Promise<AdminAnalyticsData> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/admin/analytics', { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Analitika ma\'lumotlarini olishda xatolik');
    return data as AdminAnalyticsData;
  },

  // Admin: Audit Logs
  async getAdminAuditLogs(): Promise<AdminAuditLog[]> {
    const headers = await getAuthHeaders(false);
    const res = await fetch('/api/admin/audit-logs', { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Audit loglarni olishda xatolik');
    return data.logs || [];
  },

  // Admin: Update settings
  async adminUpdateSettings(settings: Partial<PlatformSettings>): Promise<PlatformSettings> {
    const headers = await getAuthHeaders(true);
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers,
      body: JSON.stringify(settings),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Sozlamalarni saqlashda xatolik');
    return data.settings;
  },
};
