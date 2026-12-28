/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import { ToastProvider, useToast } from './components/Toast';
import { Sidebar, NavTab } from './components/Sidebar';
import { Navbar } from './components/Navbar';
import { MobileNav } from './components/MobileNav';
import { Dashboard } from './pages/Dashboard';
import { ImportVocabulary } from './pages/ImportVocabulary';
import { Flashcards } from './pages/Flashcards';
import { IrregularVerbs } from './pages/IrregularVerbs';
import { Speaking } from './pages/Speaking';
import { SpeakingVideos } from './pages/SpeakingVideos';
import { SpeakingBuddy } from './pages/SpeakingBuddy';
import { AIChat } from './pages/AIChat';
import { Grammar } from './pages/Grammar';
import { Practice } from './pages/Practice';
import { MyWords } from './pages/MyWords';
import { Progress } from './pages/Progress';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { VocabularyWord, UserStats } from './types/vocabulary';
import { IrregularVerb } from './types/irregularVerbs';
import { GrammarTopic } from './types/grammar';
import { Storage } from './utils/storage';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AuthModal } from './components/AuthModal';
import { UpgradeProModal } from './components/UpgradeProModal';
import { OldWordsArchiveModal } from './components/OldWordsArchiveModal';
import { AdminPanel } from './pages/AdminPanel';
import { ShieldAlert, ArrowLeft, Ban, LogOut } from 'lucide-react';

export function AppContent() {
  const toast = useToast();
  const { user, loading, isAdmin, isBlocked, logout } = useAuth();
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [currentTab, setCurrentTab] = useState<NavTab>('home');
  const [words, setWords] = useState<VocabularyWord[]>([]);
  const [stats, setStats] = useState<UserStats>(() => Storage.getUserStats());

  // Modals
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [oldWordsToPrompt, setOldWordsToPrompt] = useState<VocabularyWord[]>([]);
  const [isArchivePromptOpen, setIsArchivePromptOpen] = useState(false);

  const navigatePath = useCallback((nextPath: string) => {
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');

  // Global search & deep-link states
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedVerbFromSearch, setSelectedVerbFromSearch] = useState<IrregularVerb | null>(null);
  const [selectedTopicFromSearch, setSelectedTopicFromSearch] = useState<GrammarTopic | null>(null);

  // Refresh words & stats
  const refreshWords = useCallback(() => {
    setWords(Storage.getWords());
  }, []);

  const refreshStats = useCallback(() => {
    setStats(Storage.getUserStats());
  }, []);

  useEffect(() => {
    refreshWords();
    refreshStats();

    const handleWordsUpdate = () => refreshWords();
    const handleStatsUpdate = () => refreshStats();

    window.addEventListener('vocabai_words_updated', handleWordsUpdate);
    window.addEventListener('vocabai_stats_updated', handleStatsUpdate);

    return () => {
      window.removeEventListener('vocabai_words_updated', handleWordsUpdate);
      window.removeEventListener('vocabai_stats_updated', handleStatsUpdate);
    };
  }, [user, refreshWords, refreshStats]);

  // Day 2+ reminder: ask if older active vocabulary should be moved to archive (never deleted)
  useEffect(() => {
    if (!user || isBlocked || isAdminRoute || words.length === 0) {
      setIsArchivePromptOpen(false);
      return;
    }

    if (Storage.hasDismissedArchivePromptToday()) {
      setIsArchivePromptOpen(false);
      return;
    }

    const oldActive = Storage.getOldActiveWords();
    if (oldActive.length > 0) {
      setOldWordsToPrompt(oldActive);
      setIsArchivePromptOpen(true);
    } else {
      setOldWordsToPrompt([]);
      setIsArchivePromptOpen(false);
    }
  }, [user, isBlocked, isAdminRoute, words]);

  const handleConfirmArchiveOldWords = () => {
    const count = Storage.archiveAllOldWords();
    setIsArchivePromptOpen(false);
    setOldWordsToPrompt([]);
    refreshWords();
    if (count > 0) {
      toast.success(`${count} ta eski so'z arxivga olindi. Ular o'chirilmadi — "My Words → Arxivda" bo'limida saqlanadi.`);
    }
  };

  const handleDismissArchivePrompt = () => {
    Storage.dismissArchivePromptToday();
    setIsArchivePromptOpen(false);
  };

  // Global shortcut (Ctrl/Cmd + K) for search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Loading Screen
  if (loading) {
    return (
      <div className="min-h-screen bg-[#070a11] text-slate-100 flex flex-col items-center justify-center p-6 space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 flex items-center justify-center text-slate-950 font-black shadow-2xl shadow-amber-400/20 text-2xl animate-pulse">
          V
        </div>
        <div className="text-amber-300 text-sm font-semibold tracking-wide">
          VocabAI yuklanmoqda...
        </div>
      </div>
    );
  }

  // Auth Protection Gate: Non-logged in users must login/register
  if (!user) {
    return (
      <div className="min-h-screen bg-[#070a11] text-slate-100 flex flex-col justify-center items-center p-4">
        <AuthModal isOpen={true} canClose={false} />
      </div>
    );
  }

  // Blocked User Gate
  if (isBlocked) {
    return (
      <div className="min-h-screen bg-[#070a11] text-slate-100 flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#0d1220] border border-rose-500/30 p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
            <Ban className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-black text-white">Your account has been blocked.</h1>
          <p className="text-xs text-slate-400">
            Hisobingiz administrator tomonidan bloklangan. Qo'shimcha ma'lumot uchun qo'llab-quvvatlash xizmatiga murojaat qiling.
          </p>
          <button
            onClick={() => logout()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs"
          >
            <LogOut className="w-4 h-4" />
            <span>Tizimdan chiqish</span>
          </button>
        </div>
      </div>
    );
  }

  // Dedicated /admin Route Gate
  if (isAdminRoute) {
    if (!isAdmin) {
      return (
        <div className="min-h-screen bg-[#070a11] text-slate-100 flex flex-col items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-[#0d1220] border border-rose-500/30 p-8 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-black text-white">Kirish taqiqlangan (403)</h1>
            <p className="text-xs text-slate-400">
              Admin Paneli faqat administrator hisobiga ega foydalanuvchilar uchun ochiq.
            </p>
            <button
              onClick={() => navigatePath('/')}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Bosh sahifaga qaytish</span>
            </button>
          </div>
        </div>
      );
    }

    return <AdminPanel onBackToApp={() => navigatePath('/')} />;
  }

  return (
    <div className="min-h-screen bg-[#070a11] text-slate-100 flex flex-col lg:flex-row antialiased">
      {/* Desktop Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onSelectTab={setCurrentTab}
        stats={stats}
        totalWordsCount={words.length}
        onOpenUpgradePro={() => setIsUpgradeModalOpen(true)}
        onOpenAdminPanel={() => navigatePath('/admin')}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen pb-20 lg:pb-10">
        {/* Top Navbar */}
        <Navbar
          currentTab={currentTab}
          onSelectTab={setCurrentTab}
          stats={stats}
          totalWords={words.length}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenUpgradePro={() => setIsUpgradeModalOpen(true)}
          onOpenAdminPanel={() => navigatePath('/admin')}
        />

        {/* Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto animate-in fade-in duration-200">
          {currentTab === 'home' && (
            <Dashboard
              words={words}
              stats={stats}
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'my-words' && (
            <MyWords
              words={words}
              onRefreshWords={refreshWords}
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'flashcards' && (
            <Flashcards
              words={words}
              onRefreshWords={refreshWords}
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'irregular-verbs' && (
            <IrregularVerbs
              onNavigate={setCurrentTab}
              selectedVerbFromSearch={selectedVerbFromSearch}
            />
          )}

          {(currentTab === 'speaking' || currentTab === 'ai-speaking') && (
            <SpeakingBuddy
              onRefreshWords={refreshWords}
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'speaking-videos' && (
            <SpeakingVideos
              onRefreshWords={refreshWords}
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'ai-chat' && (
            <AIChat
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'grammar' && (
            <Grammar
              selectedTopicFromSearch={selectedTopicFromSearch}
            />
          )}

          {currentTab === 'practice' && (
            <Practice
              words={words}
              onRefreshWords={refreshWords}
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'progress' && (
            <Progress
              words={words}
              stats={stats}
              onRefreshStats={refreshStats}
              onNavigate={setCurrentTab}
            />
          )}

          {currentTab === 'import' && (
            <ImportVocabulary
              onNavigate={setCurrentTab}
              onRefreshWords={refreshWords}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <MobileNav currentTab={currentTab} onSelectTab={setCurrentTab} />

      {/* Global Search Modal */}
      <GlobalSearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onNavigate={setCurrentTab}
        words={words}
        onOpenVerbDetail={(v) => {
          setSelectedVerbFromSearch(v);
          setCurrentTab('irregular-verbs');
        }}
        onOpenGrammarTopic={(g) => {
          setSelectedTopicFromSearch(g);
          setCurrentTab('grammar');
        }}
      />

      {/* PRO Upgrade Modal */}
      <UpgradeProModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
      />

      {/* Second-Day Old Vocabulary Archive Prompt (Never Deletes) */}
      <OldWordsArchiveModal
        isOpen={isArchivePromptOpen}
        oldWords={oldWordsToPrompt}
        onConfirmArchive={handleConfirmArchiveOldWords}
        onKeepActive={handleDismissArchivePrompt}
      />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ToastProvider>
  );
}
