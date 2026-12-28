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
  daily_speaking_limit: number; // in minutes (default 10)
  is_blocked: boolean;
  blocked_at?: string | null;
  blocked_reason?: string | null;
  last_active_at?: string | null;
  last_login_at?: string | null;
  speaking_sessions_count?: number;
  words_learned_count?: number;
  // Computed fields returned by admin endpoints
  online_status?: UserOnlineStatus;
  is_pro_active?: boolean;
  is_pro_expired?: boolean;
  is_pro_expiring_soon?: boolean;
}

export interface PlatformSettings {
  pro_price_som: number; // default: 5000
  pro_duration_days: number; // default: 30
  free_daily_speaking_limit_minutes: number; // default: 10
  payment_card_number: string;
  payment_card_holder: string;
  payment_phone: string;
  payment_instructions?: string;
  support_telegram?: string;
}

export interface SubscriptionPaymentRequest {
  id: string;
  user_id: string;
  email: string;
  user_name: string;
  plan_name?: string;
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
  date: string; // YYYY-MM-DD
  label: string; // Mon, Tue, etc.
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

export interface AdminOverviewData {
  totalUsers: number;
  onlineNow: number;
  offlineUsers: number;
  proUsers: number;
  expiringSoonPro: number;
  expiredPro: number;
  freeUsers: number;
  blockedUsers: number;
  pendingRequests: number;
  approvedRequests: number;
  rejectedRequests: number;
  totalRevenueSom: number;
  totalSpeakingSessions: number;
  totalWordsLearned: number;
  todayVisitors: number;
  todayActive: number;
  weekActive: number;
  monthActive: number;
  newUsersToday: number;
  newUsersWeek: number;
  newUsersMonth: number;
  dailyActiveChart: DailyActivityStat[];
  recentActivity: RecentActivityEvent[];
  settings: PlatformSettings;
  dataSource: 'supabase' | 'local';
  serverTime: string;
}

export interface AdminAnalyticsData {
  dailyChart: DailyActivityStat[];
  totalSpeakingSessions: number;
  averageSpeakingSeconds: number;
  averageSpeakingScore: number;
  activeSpeakersCount: number;
  recentSpeakingSessions: SpeakingSessionRecord[];
  totalWordsLearned: number;
  topLearners: Array<{
    user_id: string;
    display_name: string;
    email: string;
    words_learned_count: number;
    speaking_sessions_count: number;
    plan: SubscriptionPlan;
  }>;
  dataSource: 'supabase' | 'local';
}
