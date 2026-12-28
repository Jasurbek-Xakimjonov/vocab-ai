-- ========================================================
-- VocabAI Database Schema, Admin Panel & Security (RLS)
-- Idempotent migration: safe to run on existing databases.
-- ========================================================

-- 1. Profiles Table (create or extend)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT,
  name TEXT,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro')),
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  pro_started_at TIMESTAMPTZ,
  pro_expires_at TIMESTAMPTZ,
  daily_speaking_limit INT NOT NULL DEFAULT 10,
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_at TIMESTAMPTZ,
  blocked_reason TEXT,
  last_active_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  speaking_sessions_count INT NOT NULL DEFAULT 0,
  words_learned_count INT NOT NULL DEFAULT 0
);

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS blocked_reason TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS speaking_sessions_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS words_learned_count INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles(id);
CREATE INDEX IF NOT EXISTS idx_profiles_plan ON public.profiles(plan);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_last_active ON public.profiles(last_active_at DESC);

-- 2. Platform Settings Table (create or extend)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id TEXT PRIMARY KEY DEFAULT 'global',
  pro_price_som INT NOT NULL DEFAULT 5000,
  pro_duration_days INT NOT NULL DEFAULT 30,
  free_daily_speaking_limit_minutes INT NOT NULL DEFAULT 10,
  payment_card_number TEXT NOT NULL DEFAULT '8600 4904 1234 5678',
  payment_card_holder TEXT NOT NULL DEFAULT 'VOCABAI EDUCATION MCHJ',
  payment_phone TEXT NOT NULL DEFAULT '+998 90 123 45 67',
  payment_instructions TEXT NOT NULL DEFAULT 'Karta raqamiga to''lov qiling, chek skrinshotini yuklang va telefon raqamingizni qoldiring.',
  support_telegram TEXT NOT NULL DEFAULT '@vocabai_support',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.platform_settings ADD COLUMN IF NOT EXISTS payment_instructions TEXT NOT NULL DEFAULT 'Karta raqamiga to''lov qiling, chek skrinshotini yuklang va telefon raqamingizni qoldiring.';
ALTER TABLE public.platform_settings ADD COLUMN IF NOT EXISTS support_telegram TEXT NOT NULL DEFAULT '@vocabai_support';

INSERT INTO public.platform_settings (id, pro_price_som, pro_duration_days, free_daily_speaking_limit_minutes)
VALUES ('global', 5000, 30, 10)
ON CONFLICT (id) DO NOTHING;

-- 3. Subscription Payment Requests Table (create or extend)
CREATE TABLE IF NOT EXISTS public.subscription_payment_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  user_name TEXT,
  plan_name TEXT NOT NULL DEFAULT 'PRO',
  amount_som INT NOT NULL DEFAULT 5000,
  duration_days INT NOT NULL DEFAULT 30,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('card', 'click', 'payme', 'uzum')),
  sender_phone TEXT NOT NULL,
  transaction_ref TEXT,
  receipt_path TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT
);

ALTER TABLE public.subscription_payment_requests ADD COLUMN IF NOT EXISTS plan_name TEXT NOT NULL DEFAULT 'PRO';
ALTER TABLE public.subscription_payment_requests ADD COLUMN IF NOT EXISTS receipt_path TEXT;
ALTER TABLE public.subscription_payment_requests ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE public.subscription_payment_requests ADD COLUMN IF NOT EXISTS approved_by TEXT;
ALTER TABLE public.subscription_payment_requests ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_sub_requests_user ON public.subscription_payment_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_sub_requests_status ON public.subscription_payment_requests(status);
CREATE INDEX IF NOT EXISTS idx_sub_requests_created ON public.subscription_payment_requests(created_at DESC);

-- 4. Daily Speaking Usage Table
CREATE TABLE IF NOT EXISTS public.daily_speaking_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  used_seconds INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_user_daily_usage UNIQUE (user_id, usage_date)
);

-- 5. Daily Active Users (real heartbeat tracking & 7-day analytics)
CREATE TABLE IF NOT EXISTS public.user_activity_daily (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  activity_date DATE NOT NULL DEFAULT CURRENT_DATE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_user_activity_day UNIQUE (user_id, activity_date)
);

CREATE INDEX IF NOT EXISTS idx_activity_daily_date ON public.user_activity_daily(activity_date DESC);

-- 6. Admin Audit Logs Table
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_email TEXT,
  action TEXT NOT NULL,
  target_user_id TEXT,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.admin_audit_logs(action);

-- ========================================================
-- SECURITY HELPERS & PRIVILEGE-ESCALATION TRIGGERS
-- ========================================================

-- Helper: true only when caller has role='admin' AND is not blocked
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND is_blocked = FALSE
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Prevent self-assignment of admin/pro/unblocked on INSERT
CREATE OR REPLACE FUNCTION public.force_default_profile_role()
RETURNS TRIGGER AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    NEW.role := 'user';
    NEW.plan := 'free';
    NEW.is_blocked := FALSE;
    NEW.pro_started_at := NULL;
    NEW.pro_expires_at := NULL;
    NEW.blocked_at := NULL;
    NEW.blocked_reason := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_force_default_profile_role ON public.profiles;
CREATE TRIGGER trg_force_default_profile_role
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.force_default_profile_role();

-- Prevent non-admin users from escalating role, plan, expiry, limit, or block status
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Only administrators can change user roles.';
    END IF;
    IF NEW.plan IS DISTINCT FROM OLD.plan
      OR NEW.pro_started_at IS DISTINCT FROM OLD.pro_started_at
      OR NEW.pro_expires_at IS DISTINCT FROM OLD.pro_expires_at THEN
      RAISE EXCEPTION 'Only administrators can modify subscription plans.';
    END IF;
    IF NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
      OR NEW.blocked_at IS DISTINCT FROM OLD.blocked_at
      OR NEW.blocked_reason IS DISTINCT FROM OLD.blocked_reason THEN
      RAISE EXCEPTION 'Only administrators can change account block status.';
    END IF;
    IF NEW.daily_speaking_limit IS DISTINCT FROM OLD.daily_speaking_limit THEN
      RAISE EXCEPTION 'Only administrators can modify daily speaking limits.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- Auto-expire PRO accounts helper (call via cron or admin query)
CREATE OR REPLACE FUNCTION public.expire_overdue_pro_profiles()
RETURNS INT AS $$
DECLARE
  affected INT;
BEGIN
  UPDATE public.profiles
  SET plan = 'free'
  WHERE plan = 'pro'
    AND pro_expires_at IS NOT NULL
    AND pro_expires_at < NOW();
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ========================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ========================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_speaking_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles Policies
DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users cannot elevate own plan" ON public.profiles;
CREATE POLICY "Users cannot elevate own plan"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (
    public.is_admin() OR (
      auth.uid() = id AND
      plan = (SELECT plan FROM public.profiles WHERE id = auth.uid()) AND
      role = (SELECT role FROM public.profiles WHERE id = auth.uid()) AND
      is_blocked = (SELECT is_blocked FROM public.profiles WHERE id = auth.uid())
    )
  );

-- Platform Settings Policies
DROP POLICY IF EXISTS "Public read platform settings" ON public.platform_settings;
CREATE POLICY "Public read platform settings"
  ON public.platform_settings FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Only admins update settings" ON public.platform_settings;
CREATE POLICY "Only admins update settings"
  ON public.platform_settings FOR UPDATE
  USING (public.is_admin());

DROP POLICY IF EXISTS "Only admins insert settings" ON public.platform_settings;
CREATE POLICY "Only admins insert settings"
  ON public.platform_settings FOR INSERT
  WITH CHECK (public.is_admin());

-- Subscription Requests Policies
DROP POLICY IF EXISTS "Users view own requests" ON public.subscription_payment_requests;
CREATE POLICY "Users view own requests"
  ON public.subscription_payment_requests FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users insert own requests" ON public.subscription_payment_requests;
CREATE POLICY "Users insert own requests"
  ON public.subscription_payment_requests FOR INSERT
  WITH CHECK (auth.uid() = user_id AND status = 'pending');

DROP POLICY IF EXISTS "Only admins review requests" ON public.subscription_payment_requests;
CREATE POLICY "Only admins review requests"
  ON public.subscription_payment_requests FOR UPDATE
  USING (public.is_admin());

-- Daily Speaking Usage Policies
DROP POLICY IF EXISTS "Users view own usage" ON public.daily_speaking_usage;
CREATE POLICY "Users view own usage"
  ON public.daily_speaking_usage FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users insert own usage" ON public.daily_speaking_usage;
CREATE POLICY "Users insert own usage"
  ON public.daily_speaking_usage FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own usage" ON public.daily_speaking_usage;
CREATE POLICY "Users update own usage"
  ON public.daily_speaking_usage FOR UPDATE
  USING (auth.uid() = user_id);

-- Daily Active Users Policies
DROP POLICY IF EXISTS "Users view own daily activity" ON public.user_activity_daily;
CREATE POLICY "Users view own daily activity"
  ON public.user_activity_daily FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users insert own daily activity" ON public.user_activity_daily;
CREATE POLICY "Users insert own daily activity"
  ON public.user_activity_daily FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own daily activity" ON public.user_activity_daily;
CREATE POLICY "Users update own daily activity"
  ON public.user_activity_daily FOR UPDATE
  USING (auth.uid() = user_id);

-- Admin Audit Logs Policies (strictly admin-only)
DROP POLICY IF EXISTS "Only admins read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Only admins read audit logs"
  ON public.admin_audit_logs FOR SELECT
  USING (public.is_admin());

DROP POLICY IF EXISTS "Only admins insert audit logs" ON public.admin_audit_logs;
CREATE POLICY "Only admins insert audit logs"
  ON public.admin_audit_logs FOR INSERT
  WITH CHECK (public.is_admin());

-- ========================================================
-- PRIVATE STORAGE BUCKET FOR PAYMENT RECEIPTS
-- ========================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('payment-receipts', 'payment-receipts', FALSE)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

DROP POLICY IF EXISTS "Users upload own receipts" ON storage.objects;
CREATE POLICY "Users upload own receipts"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'payment-receipts'
    AND (storage.foldername(name))[1] = auth.uid()::TEXT
  );

DROP POLICY IF EXISTS "Admins or owners read receipts" ON storage.objects;
CREATE POLICY "Admins or owners read receipts"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'payment-receipts'
    AND (
      public.is_admin()
      OR (storage.foldername(name))[1] = auth.uid()::TEXT
    )
  );
