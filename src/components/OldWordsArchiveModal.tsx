import React from 'react';
import { Archive, ShieldCheck, CalendarClock, X } from 'lucide-react';
import { VocabularyWord } from '../types/vocabulary';

interface OldWordsArchiveModalProps {
  isOpen: boolean;
  oldWords: VocabularyWord[];
  title?: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirmArchive: () => void;
  onKeepActive: () => void;
}

export const OldWordsArchiveModal: React.FC<OldWordsArchiveModalProps> = ({
  isOpen,
  oldWords,
  title = "Eski lug'atlar arxivga olinsinmi?",
  description,
  confirmLabel = 'Ha, arxivga olinsin',
  cancelLabel = "Yo'q, hozircha qolsin",
  onConfirmArchive,
  onKeepActive,
}) => {
  if (!isOpen || oldWords.length === 0) return null;

  const previewWords = oldWords.slice(0, 8);
  const remainingCount = Math.max(0, oldWords.length - previewWords.length);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-lg rounded-3xl bg-[#0d1322] border border-amber-400/25 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="p-6 pb-4 flex items-start justify-between gap-4 border-b border-white/5">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 uppercase tracking-wider mb-1">
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Yangi kun eslatmasi</span>
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-white leading-snug">
                {title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onKeepActive}
            className="p-1.5 rounded-xl text-slate-500 hover:text-white hover:bg-white/5 transition-colors"
            title="Yopish"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          <p className="text-sm text-slate-300 leading-relaxed">
            {description || (
              <>
                Kecha va undan oldin qo'shilgan{' '}
                <strong className="text-amber-300">{oldWords.length} ta</strong> faol so'z bor.
                Yangi lug'atlarni eski so'zlarsiz bemalol yodlash uchun ularni arxivga olishni
                xohlaysizmi?
              </>
            )}
          </p>

          {/* Guarantee Banner */}
          <div className="flex items-start gap-2.5 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-xs leading-relaxed">
              <strong>Eski so'zlar o'chirilmaydi!</strong> Ular arxivda xavfsiz saqlanadi va
              istalgan payt <strong>"My Words → Arxivda"</strong> bo'limidan qayta faollashtirish
              mumkin.
            </p>
          </div>

          {/* Preview List */}
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
              Arxivga olinadigan so'zlar namunasi
            </span>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
              {previewWords.map((w) => (
                <span
                  key={w.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 text-xs"
                >
                  <span className="font-semibold text-white">{w.word}</span>
                  <span className="text-slate-500">—</span>
                  <span className="text-amber-300/90 max-w-[140px] truncate">{w.translation}</span>
                </span>
              ))}
              {remainingCount > 0 && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-slate-900/60 border border-white/5 text-xs text-slate-400">
                  +{remainingCount} ta yana
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="px-6 pb-6 pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onKeepActive}
            className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs sm:text-sm border border-white/10 transition-colors"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            onClick={onConfirmArchive}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-slate-950 font-bold text-xs sm:text-sm shadow-lg shadow-amber-400/20 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
          >
            <Archive className="w-4 h-4" />
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
