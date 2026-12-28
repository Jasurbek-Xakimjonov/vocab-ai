import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  platformStore,
  enrichUserProfile,
  buildDailyChart,
  UserSubscriptionProfile,
} from './serverPlatformStore.js';

dotenv.config();

// Server-side Supabase helpers (NEVER expose service role key to client)
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function getSupabasePublicClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || SUPABASE_ANON_KEY.includes('USE_THE_SUPABASE')) {
    return null;
  }
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getSupabasePrivilegedClient(userAccessToken?: string): SupabaseClient | null {
  if (!SUPABASE_URL) return null;
  if (SUPABASE_SERVICE_ROLE_KEY) {
    return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  if (userAccessToken && SUPABASE_ANON_KEY && !SUPABASE_ANON_KEY.includes('USE_THE_SUPABASE')) {
    return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${userAccessToken}` } },
    });
  }
  return null;
}

interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  token: string;
  isAdmin: boolean;
  isBlocked: boolean;
  role: 'user' | 'admin';
}

function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

async function resolveAuthUser(req: express.Request): Promise<AuthenticatedUser | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  const supa = getSupabasePublicClient();
  if (!supa) return null;

  try {
    const { data, error } = await supa.auth.getUser(token);
    if (error || !data?.user) return null;

    const u = data.user;
    const email = u.email || '';
    const name =
      (u.user_metadata?.name as string) ||
      (u.user_metadata?.full_name as string) ||
      email.split('@')[0] ||
      'User';

    let role: 'user' | 'admin' = platformStore.isEnvAdminEmail(email) ? 'admin' : 'user';
    let isBlocked = false;

    // Check authoritative Supabase profiles table if accessible
    const scoped = getSupabasePrivilegedClient(token);
    if (scoped) {
      try {
        const { data: profileRow } = await scoped
          .from('profiles')
          .select('role, is_blocked')
          .eq('id', u.id)
          .maybeSingle();

        if (profileRow) {
          if (profileRow.role === 'admin') role = 'admin';
          if (profileRow.is_blocked) isBlocked = true;
        }
      } catch {
        // Table or columns may not be migrated yet; fall back to server store below
      }
    }

    // Sync with local store (also checks local block/admin overrides)
    const localProfile = platformStore.getUser(u.id);
    if (localProfile) {
      if (localProfile.is_blocked) isBlocked = true;
      if (localProfile.role === 'admin' && !platformStore.isEnvAdminEmail(email)) {
        // Keep local admin role only if explicitly granted in store / DB
        role = role === 'admin' ? 'admin' : localProfile.role;
      }
    }

    return {
      id: u.id,
      email,
      name,
      token,
      role,
      isAdmin: role === 'admin' && !isBlocked,
      isBlocked,
    };
  } catch {
    return null;
  }
}

async function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const authUser = await resolveAuthUser(req);
  if (!authUser) {
    return res.status(401).json({
      error: "Tizimga kirish talab qilinadi (Unauthorized).",
    });
  }
  if (authUser.isBlocked) {
    return res.status(403).json({
      error: "Your account has been blocked.",
      isBlocked: true,
    });
  }
  (req as any).authUser = authUser;
  next();
}

async function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const authUser = await resolveAuthUser(req);
  if (!authUser) {
    return res.status(401).json({
      error: "Admin paneliga kirish uchun tizimga kiring (Unauthorized).",
    });
  }
  if (authUser.isBlocked) {
    return res.status(403).json({
      error: "Your account has been blocked.",
      isBlocked: true,
    });
  }
  if (!authUser.isAdmin) {
    return res.status(403).json({
      error: "Sizda administrator huquqi yo'q (Forbidden).",
    });
  }
  (req as any).authUser = authUser;
  next();
}

// Helper: Fetch profiles from Supabase if available & accessible by admin
async function tryFetchSupabaseProfiles(token: string): Promise<UserSubscriptionProfile[] | null> {
  const client = getSupabasePrivilegedClient(token);
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('profiles')
      .select('id, user_id, email, name, display_name, plan, role, created_at, pro_started_at, pro_expires_at, daily_speaking_limit, is_blocked, blocked_at, blocked_reason, last_active_at, last_login_at, speaking_sessions_count, words_learned_count')
      .order('created_at', { ascending: false });

    if (error || !data || data.length === 0) return null;

    return data.map((row: any) =>
      enrichUserProfile({
        user_id: row.id || row.user_id,
        email: row.email || '',
        display_name: row.display_name || row.name || (row.email || '').split('@')[0] || 'User',
        plan: row.plan === 'pro' ? 'pro' : 'free',
        role: row.role === 'admin' ? 'admin' : 'user',
        created_at: row.created_at || new Date().toISOString(),
        pro_started_at: row.pro_started_at || null,
        pro_expires_at: row.pro_expires_at || null,
        daily_speaking_limit: Number(row.daily_speaking_limit) || 10,
        is_blocked: Boolean(row.is_blocked),
        blocked_at: row.blocked_at || null,
        blocked_reason: row.blocked_reason || null,
        last_active_at: row.last_active_at || null,
        last_login_at: row.last_login_at || null,
        speaking_sessions_count: Number(row.speaking_sessions_count) || 0,
        words_learned_count: Number(row.words_learned_count) || 0,
      })
    );
  } catch {
    return null;
  }
}

// Helper: Mirror user profile changes to Supabase if configured
async function syncProfileToSupabase(
  token: string,
  userId: string,
  payload: Record<string, any>
): Promise<void> {
  const client = getSupabasePrivilegedClient(token);
  if (!client) return;
  try {
    await client.from('profiles').update(payload).eq('id', userId);
  } catch {
    // Graceful fallback when Supabase migration not yet applied
  }
}

async function syncAuditLogToSupabase(
  token: string,
  entry: {
    admin_id: string;
    admin_email: string;
    action: string;
    target_user_id: string | null;
    details: string;
  }
): Promise<void> {
  const client = getSupabasePrivilegedClient(token);
  if (!client) return;
  try {
    await client.from('admin_audit_logs').insert(entry);
  } catch {
    // Graceful fallback when table not yet migrated
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Generous limit for high-res textbook and worksheet images
app.use(express.json({ limit: '25mb' }));

// Server-side Gemini Client
function getGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GEMINI_KEY ||
    ''
  ).trim();
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in environment variables.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Fast-failover helper for Gemini generation with minimal thinking latency for voice interaction
async function generateContentWithFallback(ai: GoogleGenAI, payload: any) {
  // Ordered models: ultra-responsive flash-lite (MINIMAL thinking ~1.2s), flagship flash (LOW thinking ~7s), then flash-latest
  const modelConfigs = [
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    { model: 'gemini-3.8-flash', thinkingLevel: ThinkingLevel.LOW },
    { model: 'gemini-flash-latest', thinkingLevel: undefined },
  ];
  let lastError: any = null;

  for (const { model, thinkingLevel } of modelConfigs) {
    try {
      console.log(`Generating speaking response with model: ${model}...`);
      const config = {
        ...payload.config,
        ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      };
      const response = await ai.models.generateContent({
        ...payload,
        model,
        config,
      });
      if (response && response.text) {
        console.log(`Generation succeeded with model: ${model}`);
        return response;
      }
    } catch (err: any) {
      lastError = err;
      const msg = err?.message || '';
      console.log(`Model ${model} returned notice (${msg}). Trying fallback model...`);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }

  throw lastError;
}

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    hasApiKey: Boolean(getGeminiApiKey()),
  });
});

// Endpoint: Analyze vocabulary image with Gemini Vision
app.post('/api/analyze-image', async (req, res) => {
  try {
    const { imageBase64, mimeType = 'image/jpeg' } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ error: 'Rasm ma\'lumoti topilmadi (Image data missing).' });
    }

    // Clean base64 string if data URL prefix exists
    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

    const ai = getGeminiClient();

    const systemPrompt = `You are an expert English lexicographer, linguistic annotator, and English-to-Uzbek language teacher.
Your job is to read images of vocabulary lists, textbook pages, worksheets, whiteboard photos, screenshots, or flashcards, and extract ALL English vocabulary items accurately.

INSTRUCTIONS:
1. Scan the image carefully for English words, phrases, idioms, and collocations that are intended as vocabulary to learn.
2. If there are vocabulary tables, word boxes, highlighted terms, or numbered word lists, extract every single vocabulary item.
3. For each word, generate:
   - "word": The clean English word/phrase in normal casing (e.g. "abroad", "check in", "significant").
   - "translation": The accurate Uzbek translation in modern Latin alphabet (e.g. "chet elda", "ro'yxatdan o'tmoq", "muhim"). If the image already includes Uzbek (or Russian) translations alongside the words, preserve and refine them into high quality Uzbek.
   - "definition": A clear, simple English learner definition (concise and easy to comprehend).
   - "example": A natural, everyday example sentence illustrating how the word is used in English.
   - "pronunciation": Standard IPA phonetic transcription (e.g. "/əˈbrɔːd/", "/ˈbjuːtɪfəl/").
   - "partOfSpeech": The grammatical part of speech in lowercase (noun, verb, adjective, adverb, phrase, phrasal verb, preposition, idiom).

CRITICAL CONSTRAINTS:
- STRICT FIDELITY: Only extract words that are actually printed or written in the image. Do NOT invent or hallucinate random words that do not appear in the image.
- IGNORE clutter: Discard textbook titles, page numbers, publisher copyrights, general instructions ("Read the text and answer").
- DEDUPLICATE: Do not include the same word multiple times.
- If a word is partially unreadable or ambiguous, skip it or extract only what is genuinely identifiable.
- Provide faithful JSON output conforming strictly to the requested schema.`;

    const payload = {
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: cleanBase64,
              },
            },
            {
              text: systemPrompt,
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            words: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  translation: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  example: { type: Type.STRING },
                  pronunciation: { type: Type.STRING },
                  partOfSpeech: { type: Type.STRING },
                },
                required: ['word', 'translation', 'definition', 'example', 'pronunciation', 'partOfSpeech'],
              },
            },
          },
          required: ['words'],
        },
      },
    };

    const response = await generateContentWithFallback(ai, payload);
    const responseText = response.text || '{}';
    const parsedData = JSON.parse(responseText);

    if (!parsedData.words || !Array.isArray(parsedData.words)) {
      return res.status(500).json({ error: 'AI javobida so\'zlar topilmadi. Qayta urinib ko\'ring.' });
    }

    res.json({
      success: true,
      count: parsedData.words.length,
      words: parsedData.words,
    });
  } catch (error: any) {
    console.error('Error in /api/analyze-image:', error);
    let userMsg = error?.message || 'Gemini tahlilida kutilmagan xatolik yuz berdi.';
    if (userMsg.includes('high demand') || userMsg.includes('503') || userMsg.includes('UNAVAILABLE')) {
      userMsg = 'AI modelida ayni paytda yuqori yuklama kuzatilmoqda. Iltimos 3-5 soniyadan so\'ng qayta urinib ko\'ring.';
    }
    res.status(500).json({
      error: userMsg,
      details: error?.toString(),
    });
  }
});

// Endpoint: Enrich text/raw vocabulary lists with AI
app.post('/api/enrich-text', async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || typeof text !== 'string' || text.trim() === '') {
      return res.status(400).json({ error: 'Matn bo\'sh bo\'lishi mumkin emas.' });
    }

    const ai = getGeminiClient();

    const payload = {
      contents: `You are an expert English-to-Uzbek language teacher and lexicographer.
Parse the following raw text or vocabulary input and produce a structured list of English words with Uzbek translations, definitions, examples, IPA pronunciations, and parts of speech.

Input text:
"""
${text}
"""

Format guidelines:
- If the text has pairs like "chet elda-abroad" or "apple - olma", recognize both the English word and the Uzbek translation.
- If it is just English words or a paragraph, identify the key vocabulary items.
- For each item, provide:
  - "word": English word/term
  - "translation": Natural Uzbek translation (Latin script)
  - "definition": Simple English definition
  - "example": Natural example sentence
  - "pronunciation": IPA transcription (e.g. "/əˈbrɔːd/")
  - "partOfSpeech": noun, verb, adjective, adverb, phrase, etc.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            words: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  translation: { type: Type.STRING },
                  definition: { type: Type.STRING },
                  example: { type: Type.STRING },
                  pronunciation: { type: Type.STRING },
                  partOfSpeech: { type: Type.STRING },
                },
                required: ['word', 'translation', 'definition', 'example', 'pronunciation', 'partOfSpeech'],
              },
            },
          },
          required: ['words'],
        },
      },
    };

    const response = await generateContentWithFallback(ai, payload);
    const parsed = JSON.parse(response.text || '{}');
    res.json({
      success: true,
      count: parsed.words?.length || 0,
      words: parsed.words || [],
    });
  } catch (error: any) {
    console.error('Error in /api/enrich-text:', error);
    let userMsg = error?.message || 'Matnni tahlil qilishda xatolik yuz berdi.';
    if (userMsg.includes('high demand') || userMsg.includes('503')) {
      userMsg = 'AI modelida ayni paytda yuqori yuklama kuzatilmoqda. Qayta urinib ko\'ring.';
    }
    res.status(500).json({
      error: userMsg,
    });
  }
});

// ========================================================
// SUBSCRIPTION, ACTIVITY & USER PROFILE APIS
// ========================================================

// Get public platform configuration & pricing
app.get('/api/subscription/config', (req, res) => {
  try {
    const settings = platformStore.getSettings();
    res.json({
      success: true,
      settings,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Authenticated user subscription profile verification (Authoritative Source of Truth)
app.post('/api/subscription/profile', async (req, res) => {
  try {
    const authUser = await resolveAuthUser(req);
    const { displayName, isLogin } = req.body || {};

    if (!authUser) {
      return res.status(401).json({
        error: "Tizimga kirish talab qilinadi (Unauthorized).",
      });
    }

    const profile = platformStore.upsertUser(
      authUser.id,
      authUser.email,
      displayName || authUser.name,
      {
        recordLogin: Boolean(isLogin),
        forcedRole: authUser.role === 'admin' ? 'admin' : undefined,
      }
    );

    if (profile.is_blocked || authUser.isBlocked) {
      return res.status(403).json({
        error: 'Your account has been blocked.',
        isBlocked: true,
        profile,
      });
    }

    // Best-effort sync of login/active timestamp to Supabase
    const nowIso = new Date().toISOString();
    syncProfileToSupabase(authUser.token, authUser.id, {
      last_active_at: nowIso,
      ...(isLogin ? { last_login_at: nowIso } : {}),
    });

    const usage = platformStore.getSpeakingUsage(authUser.id);

    res.json({
      success: true,
      profile,
      usage,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Real activity heartbeat (updates online status & daily active users)
app.post('/api/activity/heartbeat', requireAuth, async (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const { isLogin = false, wordsLearnedCount } = req.body || {};

    const profile = platformStore.recordHeartbeat(
      authUser.id,
      authUser.email,
      authUser.name,
      Boolean(isLogin)
    );

    if (typeof wordsLearnedCount === 'number' && Number.isFinite(wordsLearnedCount)) {
      platformStore.syncWordsLearned(authUser.id, wordsLearnedCount);
    }

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.split('T')[0];
    const supa = getSupabasePrivilegedClient(authUser.token);
    if (supa) {
      try {
        await supa.from('profiles').update({
          last_active_at: nowIso,
          ...(isLogin ? { last_login_at: nowIso } : {}),
          ...(typeof wordsLearnedCount === 'number' && Number.isFinite(wordsLearnedCount)
            ? { words_learned_count: Math.max(0, Math.floor(wordsLearnedCount)) }
            : {}),
        }).eq('id', authUser.id);
        await supa.from('user_activity_daily').upsert(
          { user_id: authUser.id, activity_date: todayDate, last_seen_at: nowIso },
          { onConflict: 'user_id,activity_date' }
        );
      } catch {
        // Ignore if migration hasn't been executed yet
      }
    }

    res.json({
      success: true,
      last_active_at: profile.last_active_at,
      online_status: profile.online_status,
      is_blocked: profile.is_blocked,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Sync real speaking session or words learned events
app.post('/api/activity/event', requireAuth, async (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const { type, topic, durationSeconds, score, wordsLearnedCount } = req.body || {};

    if (type === 'speaking_session') {
      platformStore.recordSpeakingSession(
        authUser.id,
        typeof topic === 'string' ? topic : 'AI Speaking',
        Number(durationSeconds) || 0,
        typeof score === 'number' ? score : undefined
      );
      const updated = platformStore.getUser(authUser.id);
      if (updated) {
        syncProfileToSupabase(authUser.token, authUser.id, {
          speaking_sessions_count: updated.speaking_sessions_count || 0,
          last_active_at: new Date().toISOString(),
        });
      }
    } else if (type === 'words_learned' && typeof wordsLearnedCount === 'number') {
      platformStore.syncWordsLearned(authUser.id, wordsLearnedCount);
      syncProfileToSupabase(authUser.token, authUser.id, {
        words_learned_count: Math.max(0, Math.floor(wordsLearnedCount)),
        last_active_at: new Date().toISOString(),
      });
    }

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// User submits payment request with optional private receipt image
app.post('/api/subscription/request', requireAuth, (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const { userName, paymentMethod, senderPhone, transactionRef, notes, receiptDataUrl } = req.body || {};
    if (!senderPhone || String(senderPhone).trim().length < 7) {
      return res.status(400).json({ error: "To'liq telefon raqami talab qilinadi." });
    }

    const allowedMethods = ['card', 'click', 'payme', 'uzum'] as const;
    const safeMethod = allowedMethods.includes(paymentMethod) ? paymentMethod : 'card';

    const request = platformStore.addPaymentRequest({
      userId: authUser.id,
      email: authUser.email,
      userName: String(userName || authUser.name).slice(0, 100),
      paymentMethod: safeMethod,
      senderPhone: String(senderPhone).trim().slice(0, 40),
      transactionRef: transactionRef ? String(transactionRef).trim().slice(0, 120) : undefined,
      notes: notes ? String(notes).trim().slice(0, 500) : undefined,
      receiptDataUrl: typeof receiptDataUrl === 'string' && receiptDataUrl.length > 0 ? receiptDataUrl : undefined,
    });

    res.json({
      success: true,
      message: "To'lov arizangiz qabul qilindi! Administrator tekshiruvidan so'ng PRO faollashadi.",
      request: { ...request, receipt_path: undefined },
    });
  } catch (error: any) {
    res.status(400).json({ error: error?.message || 'Server error' });
  }
});

// User views ONLY their own payment requests
app.get('/api/subscription/my-requests', requireAuth, (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const allRequests = platformStore.getPaymentRequests();
    const userRequests = allRequests
      .filter((r) => r.user_id === authUser.id)
      .map((r) => ({ ...r, receipt_path: undefined }));

    res.json({
      success: true,
      requests: userRequests,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Query authenticated user's current daily speaking usage status
app.get('/api/subscription/speaking-usage', requireAuth, (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const usage = platformStore.getSpeakingUsage(authUser.id);
    res.json({
      success: true,
      usage,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Safely increment authenticated user's speaking duration
app.post('/api/subscription/speaking-usage/increment', requireAuth, (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const { seconds = 30 } = req.body || {};
    const safeSeconds = Math.max(0, Math.min(600, Number(seconds) || 0));
    const usage = platformStore.incrementSpeakingUsage(authUser.id, safeSeconds);
    res.json({
      success: true,
      usage,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// ========================================================
// ADMIN APIS (STRICTLY AUTHENTICATED + ADMIN ROLE ONLY)
// ========================================================

// Admin Overview (real computed data from Supabase when available, else server store)
app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const localOverview = platformStore.getAdminOverview();
    const supaProfiles = await tryFetchSupabaseProfiles(authUser.token);

    if (supaProfiles && supaProfiles.length > 0) {
      // Merge Supabase profiles with local heartbeat/stats when newer
      const mergedMap = new Map<string, UserSubscriptionProfile>();
      for (const u of supaProfiles) mergedMap.set(u.user_id, u);
      for (const lu of platformStore.getAllUsers()) {
        const existing = mergedMap.get(lu.user_id);
        if (!existing) {
          mergedMap.set(lu.user_id, lu);
        } else {
          const luActive = lu.last_active_at ? new Date(lu.last_active_at).getTime() : 0;
          const exActive = existing.last_active_at ? new Date(existing.last_active_at).getTime() : 0;
          mergedMap.set(
            lu.user_id,
            enrichUserProfile({
              ...existing,
              last_active_at: luActive > exActive ? lu.last_active_at : existing.last_active_at,
              last_login_at: existing.last_login_at || lu.last_login_at,
              speaking_sessions_count: Math.max(
                existing.speaking_sessions_count || 0,
                lu.speaking_sessions_count || 0
              ),
              words_learned_count: Math.max(
                existing.words_learned_count || 0,
                lu.words_learned_count || 0
              ),
            })
          );
        }
      }

      const users = Array.from(mergedMap.values());
      const now = Date.now();
      const dayAgo = now - 24 * 60 * 60 * 1000;
      const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
      const monthAgo = now - 30 * 24 * 60 * 60 * 1000;

      const dailyActiveMap: Record<string, string[]> = {};
      for (const day of localOverview.dailyActiveChart) {
        dailyActiveMap[day.date] = [];
      }
      for (const u of users) {
        if (u.last_active_at) {
          const dKey = u.last_active_at.split('T')[0];
          if (!dailyActiveMap[dKey]) dailyActiveMap[dKey] = [];
          if (!dailyActiveMap[dKey].includes(u.user_id)) {
            dailyActiveMap[dKey].push(u.user_id);
          }
        }
      }

      const proUsers = users.filter((u) => u.is_pro_active).length;

      return res.json({
        success: true,
        ...localOverview,
        totalUsers: users.length,
        onlineNow: users.filter((u) => u.online_status === 'online').length,
        offlineUsers: users.filter((u) => u.online_status === 'offline').length,
        proUsers,
        expiringSoonPro: users.filter((u) => u.is_pro_expiring_soon).length,
        expiredPro: users.filter((u) => u.is_pro_expired).length,
        freeUsers: users.length - proUsers,
        blockedUsers: users.filter((u) => u.is_blocked).length,
        totalSpeakingSessions: Math.max(
          localOverview.totalSpeakingSessions,
          users.reduce((s, u) => s + (u.speaking_sessions_count || 0), 0)
        ),
        totalWordsLearned: users.reduce((s, u) => s + (u.words_learned_count || 0), 0),
        todayActive: users.filter((u) => u.last_active_at && new Date(u.last_active_at).getTime() >= dayAgo).length,
        todayVisitors: users.filter((u) => u.last_active_at && new Date(u.last_active_at).getTime() >= dayAgo).length,
        weekActive: users.filter((u) => u.last_active_at && new Date(u.last_active_at).getTime() >= weekAgo).length,
        monthActive: users.filter((u) => u.last_active_at && new Date(u.last_active_at).getTime() >= monthAgo).length,
        newUsersToday: users.filter((u) => new Date(u.created_at).getTime() >= dayAgo).length,
        newUsersWeek: users.filter((u) => new Date(u.created_at).getTime() >= weekAgo).length,
        newUsersMonth: users.filter((u) => new Date(u.created_at).getTime() >= monthAgo).length,
        dailyActiveChart: buildDailyChart(dailyActiveMap, users),
        dataSource: 'supabase',
      });
    }

    res.json({
      success: true,
      ...localOverview,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Get all users (never exposes passwords)
app.get('/api/admin/users', requireAdmin, async (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const localUsers = platformStore.getAllUsers();
    const supaProfiles = await tryFetchSupabaseProfiles(authUser.token);

    if (supaProfiles && supaProfiles.length > 0) {
      const mergedMap = new Map<string, UserSubscriptionProfile>();
      for (const u of supaProfiles) mergedMap.set(u.user_id, u);
      for (const lu of localUsers) {
        const existing = mergedMap.get(lu.user_id);
        if (!existing) {
          mergedMap.set(lu.user_id, lu);
        } else {
          const luActive = lu.last_active_at ? new Date(lu.last_active_at).getTime() : 0;
          const exActive = existing.last_active_at ? new Date(existing.last_active_at).getTime() : 0;
          mergedMap.set(
            lu.user_id,
            enrichUserProfile({
              ...existing,
              last_active_at: luActive > exActive ? lu.last_active_at : existing.last_active_at,
              last_login_at: existing.last_login_at || lu.last_login_at,
              speaking_sessions_count: Math.max(
                existing.speaking_sessions_count || 0,
                lu.speaking_sessions_count || 0
              ),
              words_learned_count: Math.max(
                existing.words_learned_count || 0,
                lu.words_learned_count || 0
              ),
            })
          );
        }
      }
      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      return res.json({ success: true, users: merged, dataSource: 'supabase' });
    }

    res.json({
      success: true,
      users: localUsers,
      dataSource: 'local',
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Update user profile (Activate/Extend/Remove PRO, block/unblock, set limit)
app.post('/api/admin/users/:userId/update', requireAdmin, async (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const { userId } = req.params;
    const {
      plan,
      role,
      is_blocked,
      blocked_reason,
      durationDaysToAdd,
      daily_speaking_limit,
      pro_expires_at,
      actionMode,
    } = req.body || {};

    // Prevent admin from accidentally blocking or demoting themselves
    if (userId === authUser.id && (is_blocked === true || role === 'user')) {
      return res.status(400).json({
        error: "O'zingizning admin hisobingizni bloklash yoki huquqini olib tashlash mumkin emas.",
      });
    }

    // Ensure user exists locally if coming from Supabase
    if (!platformStore.getUser(userId)) {
      const supaProfiles = await tryFetchSupabaseProfiles(authUser.token);
      const match = supaProfiles?.find((u) => u.user_id === userId);
      if (match) {
        platformStore.upsertUser(match.user_id, match.email, match.display_name, {
          forcedRole: match.role,
        });
      }
    }

    const updated = platformStore.updateUser(userId, {
      plan,
      role,
      is_blocked,
      blocked_reason,
      durationDaysToAdd,
      daily_speaking_limit,
      pro_expires_at,
      actionMode,
    });

    if (!updated) {
      return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
    }

    // Mirror to Supabase profiles
    await syncProfileToSupabase(authUser.token, userId, {
      plan: updated.plan,
      pro_started_at: updated.pro_started_at,
      pro_expires_at: updated.pro_expires_at,
      daily_speaking_limit: updated.daily_speaking_limit,
      is_blocked: updated.is_blocked,
      blocked_at: updated.blocked_at,
      blocked_reason: updated.blocked_reason,
      ...(role !== undefined ? { role: updated.role } : {}),
    });

    // Write Audit Log
    let action = 'Admin updated user';
    let details = `Updated profile for ${updated.email}`;
    if (actionMode === 'activate') {
      action = 'Admin activated PRO';
      details = `Activated PRO for ${updated.email} (${durationDaysToAdd || 30} days)`;
    } else if (actionMode === 'extend') {
      action = 'Admin extended PRO';
      details = `Extended PRO for ${updated.email} (+${durationDaysToAdd || 30} days)`;
    } else if (actionMode === 'remove' || plan === 'free') {
      action = 'Admin removed PRO';
      details = `Removed PRO plan for ${updated.email}`;
    } else if (is_blocked === true) {
      action = 'Admin blocked user';
      details = `Blocked ${updated.email}${blocked_reason ? `: ${blocked_reason}` : ''}`;
    } else if (is_blocked === false) {
      action = 'Admin unblocked user';
      details = `Unblocked ${updated.email}`;
    } else if (daily_speaking_limit !== undefined) {
      action = 'Admin updated speaking limit';
      details = `Set daily limit to ${updated.daily_speaking_limit} min for ${updated.email}`;
    }

    const logEntry = {
      admin_id: authUser.id,
      admin_email: authUser.email,
      action,
      target_user_id: userId,
      details,
    };
    platformStore.addAuditLog(logEntry);
    await syncAuditLogToSupabase(authUser.token, logEntry);

    res.json({
      success: true,
      user: updated,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Get all payment requests & history
app.get('/api/admin/requests', requireAdmin, (req, res) => {
  try {
    const requests = platformStore.getPaymentRequests().map((r) => ({
      ...r,
      receipt_path: undefined,
    }));
    res.json({
      success: true,
      requests,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Privately serve payment receipt image (strictly authenticated admin only)
app.get('/api/admin/requests/:requestId/receipt', requireAdmin, (req, res) => {
  try {
    const { requestId } = req.params;
    const request = platformStore.getPaymentRequestById(requestId);
    if (!request || !request.receipt_path) {
      return res.status(404).json({ error: 'Chek rasmi topilmadi.' });
    }
    const resolved = platformStore.resolveReceiptFile(request.receipt_path);
    if (!resolved) {
      return res.status(404).json({ error: 'Chek fayli serverda topilmadi.' });
    }
    res.setHeader('Content-Type', request.receipt_mime || 'image/jpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.sendFile(resolved);
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Review payment request (approve/reject with reason & audit log)
app.post('/api/admin/requests/:requestId/review', requireAdmin, async (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const { requestId } = req.params;
    const { status, durationDays = 30, rejectionReason } = req.body || {};

    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: "Status approved yoki rejected bo'lishi shart." });
    }

    const result = platformStore.reviewPaymentRequest(
      requestId,
      status,
      authUser.email,
      {
        customDays: Number(durationDays),
        rejectionReason: typeof rejectionReason === 'string' ? rejectionReason : undefined,
      }
    );

    if (!result.success || !result.request) {
      return res.status(404).json({ error: 'Ariza topilmadi' });
    }

    if (status === 'approved' && result.user) {
      await syncProfileToSupabase(authUser.token, result.user.user_id, {
        plan: 'pro',
        pro_started_at: result.user.pro_started_at,
        pro_expires_at: result.user.pro_expires_at,
      });
    }

    const logEntry = {
      admin_id: authUser.id,
      admin_email: authUser.email,
      action: status === 'approved' ? 'Admin approved payment & activated PRO' : 'Admin rejected payment',
      target_user_id: result.request.user_id,
      details:
        status === 'approved'
          ? `Approved ${result.request.amount_som.toLocaleString()} so'm (${result.request.email}), +${durationDays} days`
          : `Rejected payment for ${result.request.email}. Reason: ${result.request.rejection_reason || 'Invalid receipt'}`,
    };
    platformStore.addAuditLog(logEntry);
    await syncAuditLogToSupabase(authUser.token, logEntry);

    res.json({
      success: true,
      message:
        status === 'approved'
          ? "To'lov tasdiqlandi va foydalanuvchiga PRO berildi! 💎"
          : 'Ariza rad etildi.',
      request: { ...result.request, receipt_path: undefined },
      user: result.user,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Detailed analytics (Speaking, Vocabulary, Top learners, 7-day chart)
app.get('/api/admin/analytics', requireAdmin, (req, res) => {
  try {
    const analytics = platformStore.getAdminAnalytics();
    res.json({
      success: true,
      ...analytics,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Audit Logs
app.get('/api/admin/audit-logs', requireAdmin, (req, res) => {
  try {
    const logs = platformStore.getAuditLogs();
    res.json({
      success: true,
      logs,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// Admin: Update platform settings
app.post('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const authUser = (req as any).authUser as AuthenticatedUser;
    const {
      pro_price_som,
      pro_duration_days,
      free_daily_speaking_limit_minutes,
      payment_card_number,
      payment_card_holder,
      payment_phone,
      payment_instructions,
      support_telegram,
    } = req.body || {};

    const updated = platformStore.updateSettings({
      pro_price_som: pro_price_som !== undefined ? Number(pro_price_som) : undefined,
      pro_duration_days: pro_duration_days !== undefined ? Number(pro_duration_days) : undefined,
      free_daily_speaking_limit_minutes:
        free_daily_speaking_limit_minutes !== undefined
          ? Number(free_daily_speaking_limit_minutes)
          : undefined,
      payment_card_number,
      payment_card_holder,
      payment_phone,
      payment_instructions,
      support_telegram,
    });

    const supa = getSupabasePrivilegedClient(authUser.token);
    if (supa) {
      try {
        await supa.from('platform_settings').upsert({
          id: 'global',
          ...updated,
          updated_at: new Date().toISOString(),
        });
      } catch {
        // Fallback if migration not applied yet
      }
    }

    const logEntry = {
      admin_id: authUser.id,
      admin_email: authUser.email,
      action: 'Admin updated settings',
      target_user_id: null,
      details: `Price: ${updated.pro_price_som} so'm, Duration: ${updated.pro_duration_days}d, Free limit: ${updated.free_daily_speaking_limit_minutes}m`,
    };
    platformStore.addAuditLog(logEntry);
    await syncAuditLogToSupabase(authUser.token, logEntry);

    res.json({
      success: true,
      message: 'Sozlamalar muvaffaqiyatli saqlandi! ✅',
      settings: updated,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Server error' });
  }
});

// ========================================================
// AI SPEAKING BUDDY CHAT API (WITH PERMISSION & USAGE CHECKS)
// ========================================================
app.post('/api/speaking-buddy/chat', async (req, res) => {
  try {
    const authUser = await resolveAuthUser(req);
    const {
      userId,
      message,
      history = [],
      level = 0,
      userName = '',
      category = 'basic',
      characterRole = '',
      topicTitle = '',
    } = req.body;

    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message is required.' });
    }

    // 1. Authoritative security & permission checks
    const effectiveUserId = authUser?.id || (typeof userId === 'string' ? userId : '');
    let userProfile = effectiveUserId ? platformStore.getUser(effectiveUserId) : null;
    if (authUser?.isBlocked || userProfile?.is_blocked) {
      return res.status(403).json({
        error: 'Your account has been blocked.',
        isBlocked: true,
      });
    }

    const usage = effectiveUserId ? platformStore.getSpeakingUsage(effectiveUserId) : null;
    const isPro = Boolean(userProfile?.is_pro_active);

    // 2. Check FREE daily speaking limit
    if (!isPro && usage && !usage.canSpeak) {
      return res.status(403).json({
        error: `Kunlik bepul ${usage.limitMinutes} daqiqalik suhbat limitingiz tugadi. Cheksiz suhbatlashish uchun PRO tarifiga o'ting! 💎`,
        limitReached: true,
        usage,
      });
    }

    const ai = getGeminiClient();

    const formattedHistory = (history || [])
      .slice(-20)
      .map((h: any) => `${h.sender === 'ai' ? 'AI' : 'User'}: ${h.englishText || h.text || ''}`)
      .join('\n');

    const previousAssistantResponses = (history || [])
      .filter((h: any) => h.sender === 'ai')
      .map((h: any) => (h.englishText || h.text || '').trim())
      .filter(Boolean);

    const lastAssistantResponse = previousAssistantResponses.slice(-1)[0] || 'None';

    // Development logging for request audit (privacy safe: no credentials/emails)
    console.log(`[Speaking Buddy AI Request]`, {
      sessionId: req.body.sessionId || 'speaking_session',
      historyMessagesCount: (history || []).length,
      latestUserMessage: message,
      previousAssistantMessage: lastAssistantResponse,
    });

    let personaInstructions = '';
    if (category === 'roleplay' && characterRole) {
      personaInstructions = `
ROLEPLAY SCENARIO:
You are roleplaying as: "${characterRole}" in the scenario: "${topicTitle}".
Stay in character! Act as a realistic, friendly ${characterRole}.
Current learner level is Level ${level} (adapt your English difficulty appropriately, from simple beginner up to fluent B2).
Still maintain warm, encouraging tone and keep responses concise (1-2 sentences).`;
    } else {
      personaInstructions = `
You are "AI Speaking Buddy", a friendly, supportive, and kind English-speaking partner for an Uzbek student learning English.
Current Level: Level ${level} (0 = Absolute Beginner, 1 = Beginner+, 2 = Elementary, 3 = Pre-Intermediate, 4 = Intermediate, 5 = Upper-Intermediate B2).`;
    }

    const systemPrompt = `${personaInstructions}

CORE RULES:
1. NATURAL HUMAN CONVERSATION & STRICT TOPIC CONTINUITY:
   - You are a real, natural, free-flowing conversation partner. Do NOT act like a rigid script or repetitive question checklist.
   - ALWAYS build directly on what the user just said and maintain logical context from previous messages.
   - NEVER repeat the same response or question if it has already been asked in the Recent Conversation Context or if the user already answered it. Look at the full conversation history before replying.
   - If the user brings up or changes to ANY topic (e.g., games, Minecraft, sports, movies, coding, food, music, school), immediately join their topic with genuine curiosity!
     Example: If user says "Let's talk about games" or "I played Minecraft today", respond about that specific topic (e.g. "Oh nice! Minecraft is so fun. What did you build?"). NEVER switch randomly to unrelated topics (like food or pizza) unless the user brings it up.
   - If user says "I usually build houses", talk specifically about building houses/architecture in games (e.g., "What materials do you use to build your houses? Wood, stone, or modern blocks?").
   - If user says "I play with my friends", ask about multiplayer gaming with their friends (e.g., "That is awesome! Do you play survival mode together?").
   - If user says "Actually, I also like horror games", seamlessly pivot to horror games (e.g., "Horror games can be spooky! Which horror game has scared you the most?").
   - Remember details the user shared during the entire conversation session.
   - If the user says "I don't understand", "What?", or "Tushunmadim", simplify your English into very short, simple words and explain briefly in Uzbek.

ANTI-REPETITION MANDATE:
- The previous assistant response was: "${lastAssistantResponse}".
- Do NOT repeat this previous response or ask the exact same question again.
- Keep the conversation varied, engaging, and dynamic.

2. COMMUNICATIVE LEVEL & RESPONSES:
   - Speak in natural English appropriate for Level ${level} (short, clear sentences, 1-2 sentences maximum).
   - End with exactly ONE engaging, open-ended or natural follow-up question related to what they just said. Do NOT ask multiple questions.
   - Every English response MUST include its exact, natural Uzbek translation underneath.

3. PEDAGOGICAL ERROR CORRECTION METHOD:
   - If the user made a noticeable grammar mistake (limit to 1 key mistake so they are not overwhelmed):
     a) Start with positive encouragement ("Good try!", "Almost correct!", "Nice effort!").
     b) Point out the mistake kindly.
     c) Explain in simple Uzbek why it's incorrect.
     d) Provide the correct English sentence and its Uzbek translation.
     e) Prompt the user to repeat it ("Can you say it again?" or "Try saying it again!").
   - IMPORTANT: If the user's sentence is natural or understandable without glaring errors, set "gentleCorrection" to null and keep the conversation flowing smoothly.

4. PRIVACY & SECURITY:
   - NEVER mention, read, reveal, or ask for the user's email address, passwords, authentication tokens, or personal credentials.
   - If user name is known (${userName ? `"${userName}"` : 'display name'}), address them warmly by name. Do not say their email.

5. SUGGESTIONS & VOCABULARY:
   - Provide 2-3 natural answer suggestions for the user (both in English and Uzbek) that directly answer your question.

Recent Conversation Context:
${formattedHistory}

User's Latest Spoken Input:
"${message}"

Provide a JSON object conforming strictly to:
{
  "englishText": "Short, friendly AI response in English following the conversation context with ONE question or prompt",
  "uzbekText": "Natural Uzbek translation of the English response",
  "gentleCorrection": null or {
    "motivation": "Good try! There is one small mistake.",
    "original": "user mistake",
    "corrected": "correct sentence",
    "correctedUz": "Uzbek translation of correct sentence",
    "explanationUz": "Simple Uzbek explanation of the rule",
    "repeatPrompt": "Can you say it again?"
  },
  "suggestions": [
    { "english": "suggestion 1", "uzbek": "translation 1" },
    { "english": "suggestion 2", "uzbek": "translation 2" },
    { "english": "suggestion 3", "uzbek": "translation 3" }
  ],
  "keyVocabulary": [
    { "word": "english word", "translation": "uzbek word", "partOfSpeech": "noun/verb/etc" }
  ]
}`;

    const payload = {
      contents: systemPrompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            englishText: { type: Type.STRING },
            uzbekText: { type: Type.STRING },
            gentleCorrection: {
              type: Type.OBJECT,
              properties: {
                motivation: { type: Type.STRING },
                original: { type: Type.STRING },
                corrected: { type: Type.STRING },
                correctedUz: { type: Type.STRING },
                explanationUz: { type: Type.STRING },
                repeatPrompt: { type: Type.STRING },
              },
            },
            suggestions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  english: { type: Type.STRING },
                  uzbek: { type: Type.STRING },
                },
                required: ['english', 'uzbek'],
              },
            },
            keyVocabulary: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  translation: { type: Type.STRING },
                  partOfSpeech: { type: Type.STRING },
                },
                required: ['word', 'translation'],
              },
            },
          },
          required: ['englishText', 'uzbekText', 'suggestions'],
        },
      },
    };

    let parsed: any = null;

    try {
      const response = await generateContentWithFallback(ai, payload);
      parsed = JSON.parse(response.text || '{}');

      // Validate gentleCorrection: only preserve if a real correction with difference was generated
      if (parsed.gentleCorrection) {
        const corr = parsed.gentleCorrection;
        const orig = (corr.original || message).trim().toLowerCase();
        const fixed = (corr.corrected || '').trim().toLowerCase();
        if (!corr.corrected || orig === fixed) {
          parsed.gentleCorrection = null;
        }
      }

      // Anti-repetition check against recent assistant responses
      const currentEnglish = (parsed.englishText || '').toLowerCase().trim();
      const isRepetitive = previousAssistantResponses.some((prev) => {
        const p = prev.toLowerCase().trim();
        return p === currentEnglish || (p.length > 15 && currentEnglish.includes(p)) || (currentEnglish.length > 15 && p.includes(currentEnglish));
      });

      if (isRepetitive && previousAssistantResponses.length > 0) {
        console.log(`[Anti-Repetition] Detected repeating response: "${parsed.englishText}". Regenerating fresh response...`);
        try {
          const retryPayload = {
            ...payload,
            contents: `${systemPrompt}\n\nURGENT ANTI-REPETITION DIRECTIVE:\nYour previously planned response was a duplicate of: "${parsed.englishText}".\nThe user's newest spoken message is: "${message}".\nYou MUST produce a COMPLETELY DIFFERENT, fresh, conversational response directly addressing: "${message}".`,
          };
          const retryRes = await generateContentWithFallback(ai, retryPayload);
          const retryParsed = JSON.parse(retryRes.text || '{}');
          if (retryParsed && retryParsed.englishText) {
            parsed = retryParsed;
          }
        } catch (retryErr) {
          console.warn('[Anti-Repetition] Retry failed, using initial response.');
        }
      }
    } catch (genErr: any) {
      console.warn('Gemini temporary spike/failure, using built-in resilient tutor engine:', genErr?.message);
      
      const clean = message.trim().toLowerCase();
      let fallbackCorrection: any = null;

      if (/\b(?:i|we|they|he|she)\s+go\b.*?\b(?:yesterday|last\s+\w+|ago)\b/i.test(clean) ||
          /\b(?:yesterday|last\s+\w+|ago)\b.*?\b(?:i|we|they|he|she)\s+go\b/i.test(clean)) {
        fallbackCorrection = {
          motivation: "Good try! There is one small mistake.",
          original: message,
          corrected: message.replace(/\bi go\b/gi, 'I went'),
          correctedUz: "Men kecha maktabga bordim.",
          explanationUz: '"Yesterday" o\'tgan vaqtni bildiradi, shuning uchun "go" o\'rniga "went" ishlatamiz.',
          repeatPrompt: "Can you say it again?",
        };
      } else if (/\bi am agree\b/i.test(clean)) {
        fallbackCorrection = {
          motivation: "Nice effort! 👍",
          original: message,
          corrected: "I agree.",
          correctedUz: "Men qo'shilaman.",
          explanationUz: '"Agree" o\'zi fe\'l hisoblanadi, shuning uchun "am" qo\'yilmaydi.',
          repeatPrompt: "Can you say it again?",
        };
      }

      // Context-aware dynamic fallback based on user's statement
      let fallbackEn = "That is very interesting! What else can you tell me about that?";
      let fallbackUz = "Bu juda qiziq! Bu haqda yana nimalarni ayta olasiz?";
      let fallbackSugg = [
        { english: "Let me explain more.", uzbek: "Ko'proq tushuntirib beray." },
        { english: "What do you think?", uzbek: "Siz nima deb o'ylaysiz?" },
      ];

      if (clean.includes('game') || clean.includes('play')) {
        if (clean.includes('horror')) {
          fallbackEn = "Horror games can be spooky and thrilling! Which horror game has scared you the most?";
          fallbackUz = "Dahshatli o'yinlar hayajonli bo'ladi! Qaysi dahshatli o'yin sizni eng ko'p qo'rqitgan?";
          fallbackSugg = [
            { english: "Five Nights at Freddy's is really scary.", uzbek: "FNAF juda qo'rqinchli." },
            { english: "I like survival horror games.", uzbek: "Menga omon qolish dahshatli o'yinlari yoqadi." },
          ];
        } else if (clean.includes('minecraft')) {
          fallbackEn = "Minecraft is such a creative game! What do you like to build or explore the most?";
          fallbackUz = "Minecraft juda ijodiy o'yin! Unda eng ko'p nima qurishni yoki kashf qilishni yoqtirasiz?";
          fallbackSugg = [
            { english: "I build big houses and castles.", uzbek: "Katta uylar va qasrlar quraman." },
            { english: "I love exploring deep caves.", uzbek: "Chuqur g'orlarni kashf qilishni yoqtiraman." },
          ];
        } else {
          fallbackEn = "I love games too! Which game is your favorite to play right now?";
          fallbackUz = "Men ham o'yinlarni yoqtiraman! Hozir qaysi o'yin sizning eng sevimlingiz?";
          fallbackSugg = [
            { english: "I play Minecraft and Roblox.", uzbek: "Men Minecraft va Roblox o'ynayman." },
            { english: "I play sports and racing games.", uzbek: "Sport va poyga o'yinlarini o'ynayman." },
          ];
        }
      } else if (clean.includes('house') || clean.includes('build')) {
        fallbackEn = "Building houses takes great imagination! What kind of house do you usually make?";
        fallbackUz = "Uy qurish katta tasavvurni talab qiladi! Odatda qanday uy qurasiz?";
        fallbackSugg = [
          { english: "I build a modern house with wood and glass.", uzbek: "Yog'och va shishadan zamonaviy uy quraman." },
          { english: "I build a castle with secret rooms.", uzbek: "Maxfiy xonalari bor qasr quraman." },
        ];
      } else if (clean.includes('friend')) {
        fallbackEn = "Playing with friends makes everything more exciting! Do you play online together or in the same room?";
        fallbackUz = "Do'stlar bilan o'ynash har doim qiziqarli! Birga onlayn o'ynaysizmi yoki bir xonadami?";
        fallbackSugg = [
          { english: "We play online with voice chat.", uzbek: "Ovozli aloqa bilan onlayn o'ynaymiz." },
          { english: "We play together at home.", uzbek: "Uyda birga o'ynaymiz." },
        ];
      }

      parsed = {
        englishText: fallbackCorrection ? "Nice effort! Let's practice that sentence together." : fallbackEn,
        uzbekText: fallbackCorrection ? "Yaxshi urinish! Keling, bu gapni birga mashq qilamiz." : fallbackUz,
        gentleCorrection: fallbackCorrection,
        suggestions: fallbackSugg,
        keyVocabulary: [],
      };
    }

    // Automatically count 25 seconds of practice usage & activity
    let updatedUsage = usage;
    if (effectiveUserId) {
      updatedUsage = platformStore.incrementSpeakingUsage(effectiveUserId, 25);
      // Record a speaking session entry on the first turn of a session
      if (Array.isArray(history) && history.length <= 1) {
        platformStore.recordSpeakingSession(
          effectiveUserId,
          topicTitle || category || 'AI Speaking',
          25
        );
      }
    }

    res.json({
      success: true,
      data: parsed,
      usage: updatedUsage,
    });
  } catch (error: any) {
    console.error('Error in /api/speaking-buddy/chat:', error);
    res.status(500).json({
      error: error?.message || 'AI suhbatdosh xatoligi.',
    });
  }
});

// Vite middleware in dev or static files in production
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    // Fallback handler to serve index.html with Vite transformations
    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api')) {
        return next();
      }
      try {
        const url = req.originalUrl;
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        next(e);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`VocabAI server is running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
