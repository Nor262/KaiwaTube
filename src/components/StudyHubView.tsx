import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  ExternalLink,
  Flame,
  GraduationCap,
  Layers,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { LEARN_LANGUAGES, type LearnLang } from '../i18n/languages';
import type { ReviewRating, StudyItem, StudyItemType, StudyStats } from '../types';
import { isItemDue, isItemMastered } from '../services/srsEngine';
import { exportStudyItemsToAnkiTsv } from '../services/studyExerciseEngine';
import {
  suggestSimilarStructuresWithGemini,
  type SimilarStructureSuggestion,
} from '../services/gemini';
import { CustomSelect } from './CustomSelect';
import {
  BuilderDictationPractice,
  ClozePractice,
  FlashcardPractice,
  QuizPractice,
  TranslateSpeakPractice,
  playStudyAudio,
} from './StudyPracticeModes';

interface StudyHubViewProps {
  items: StudyItem[];
  stats: StudyStats;
  apiKey: string;
  geminiModel: string;
  onSaveItem: (draft: Omit<StudyItem, 'id' | 'itemKey' | 'fsrs' | 'createdAt' | 'updatedAt'>) => void;
  onReviewItem: (item: StudyItem, rating: ReviewRating) => void;
  onDeleteItem: (item: StudyItem) => void;
  onOpenVideoAt: (videoId: string, timestampSec?: number) => void;
  onOpenSettings: () => void;
}

type StudyTab = 'notebook' | 'flashcard' | 'cloze' | 'translate' | 'builder' | 'quiz';

export const StudyHubView: React.FC<StudyHubViewProps> = ({
  items,
  stats,
  apiKey,
  geminiModel,
  onSaveItem,
  onReviewItem,
  onDeleteItem,
  onOpenVideoAt,
  onOpenSettings,
}) => {
  const { targetLang, t } = useI18n();
  const [activeTab, setActiveTab] = useState<StudyTab>('notebook');
  const [langFilter, setLangFilter] = useState<'all' | LearnLang>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | StudyItemType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Manual Add Form
  const [showAddForm, setShowAddForm] = useState(false);
  const [newType, setNewType] = useState<StudyItemType>('vocab');
  const [newLang, setNewLang] = useState<LearnLang>('ja');
  const [newFront, setNewFront] = useState('');
  const [newReading, setNewReading] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newNote, setNewNote] = useState('');

  // Similar structures state keyed by item.id
  const [similarMap, setSimilarMap] = useState<Record<string, SimilarStructureSuggestion[]>>({});
  const [similarLoadingId, setSimilarLoadingId] = useState<string | null>(null);
  const [similarError, setSimilarError] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      if (langFilter !== 'all' && it.sourceLang !== langFilter) return false;
      if (typeFilter !== 'all' && it.itemType !== typeFilter) return false;
      if (!q) return true;
      return (
        it.front.toLowerCase().includes(q) ||
        it.meaning.toLowerCase().includes(q) ||
        (it.reading || '').toLowerCase().includes(q) ||
        (it.note || '').toLowerCase().includes(q)
      );
    });
  }, [items, langFilter, typeFilter, searchQuery]);

  const handleExportAnki = () => {
    const tsv = exportStudyItemsToAnkiTsv(filteredItems);
    const blob = new Blob([tsv], { type: 'text/tab-separated-values;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kaiwatube-anki-${langFilter}.tsv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newMeaning.trim()) return;
    onSaveItem({
      itemType: newType,
      sourceLang: newLang,
      targetLang,
      front: newFront.trim(),
      reading: newReading.trim() || undefined,
      meaning: newMeaning.trim(),
      note: newNote.trim() || undefined,
    });
    setNewFront('');
    setNewReading('');
    setNewMeaning('');
    setNewNote('');
    setShowAddForm(false);
  };

  const handleLoadSimilar = async (item: StudyItem) => {
    if (!apiKey.trim()) {
      onOpenSettings();
      return;
    }
    setSimilarLoadingId(item.id);
    setSimilarError(null);
    try {
      const res = await suggestSimilarStructuresWithGemini(
        apiKey,
        {
          pattern: item.front,
          meaning: item.meaning,
          contextSentence: item.contextSentence,
          sourceLang: item.sourceLang,
          targetLang,
        },
        geminiModel
      );
      setSimilarMap((prev) => ({ ...prev, [item.id]: res.suggestions }));
    } catch (err: any) {
      setSimilarError(err?.message || 'Không thể gợi ý cấu trúc tương tự.');
    } finally {
      setSimilarLoadingId(null);
    }
  };

  const tabs: Array<{ id: StudyTab; label: string }> = [
    { id: 'notebook', label: `${t('studyTabNotebook')} (${filteredItems.length})` },
    { id: 'flashcard', label: t('studyTabFlashcard') },
    { id: 'cloze', label: t('studyTabCloze') },
    { id: 'translate', label: t('studyTabTranslate') },
    { id: 'builder', label: t('studyTabBuilder') },
    { id: 'quiz', label: t('studyTabQuiz') },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--bg)] overflow-y-auto">
      <div className="kt-workspace py-6 space-y-6 pb-16">
        {/* Header & Stats Dashboard */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-[var(--text)]" strokeWidth={1.6} />
            </div>
            <div>
              <h1 className="m-0 text-[20px] font-semibold text-[var(--text)]">{t('studyTitle')}</h1>
              <p className="m-0 text-[12.5px] text-[var(--muted)]">
                Lưu từ vựng, câu chưa nhớ & cấu trúc ngữ pháp từ video để ôn luyện chủ động
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3 py-1.5 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] text-[12.5px]">
              <span className="text-[var(--muted)]">{t('studyDueToday')}: </span>
              <span className="font-mono font-semibold text-[var(--text)]">{stats.dueToday}</span>
            </div>
            <div className="px-3 py-1.5 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] text-[12.5px] inline-flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-[var(--muted)]">{t('studyStreak')}: </span>
              <span className="font-mono font-semibold text-[var(--text)]">{stats.streakDays}d</span>
            </div>
            <div className="px-3 py-1.5 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] text-[12.5px]">
              <span className="text-[var(--muted)]">{t('studyMastered')}: </span>
              <span className="font-mono font-semibold text-emerald-400">
                {stats.masteredCount}/{stats.totalItems}
              </span>
            </div>
          </div>
        </div>

        {/* Filter Bar + Sub-tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-[8px] border text-[12.5px] font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--surface-2)] border-[var(--border-strong)] text-[var(--text)]'
                      : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <CustomSelect
              value={langFilter}
              onChange={(v) => setLangFilter(v as 'all' | LearnLang)}
              options={[
                { value: 'all', label: 'Mọi ngôn ngữ' },
                ...(['ja', 'en', 'ko', 'zh'] as LearnLang[]).map((c) => ({
                  value: c,
                  label: `${LEARN_LANGUAGES[c].shortLabel} · ${LEARN_LANGUAGES[c].nativeName}`,
                })),
              ]}
              size="sm"
              ariaLabel="Lọc theo ngôn ngữ"
            />
            <CustomSelect
              value={typeFilter}
              onChange={(v) => setTypeFilter(v as 'all' | StudyItemType)}
              options={[
                { value: 'all', label: 'Mọi loại thẻ' },
                { value: 'vocab', label: 'Từ vựng' },
                { value: 'sentence', label: 'Câu thoại' },
                { value: 'grammar', label: 'Ngữ pháp' },
              ]}
              size="sm"
              align="right"
              ariaLabel="Lọc theo loại thẻ"
            />
          </div>
        </div>

        {/* Active Mode Content */}
        {activeTab === 'notebook' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm từ vựng, câu hoặc cấu trúc..."
                  className="kt-input w-full pl-9"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className="kt-btn kt-btn--primary kt-btn--sm"
                >
                  <Plus className="w-3.5 h-3.5" /> {t('studyAddManual')}
                </button>
                <button
                  type="button"
                  onClick={handleExportAnki}
                  disabled={filteredItems.length === 0}
                  className="kt-btn kt-btn--sm"
                >
                  <Download className="w-3.5 h-3.5" /> {t('studyExportAnki')}
                </button>
              </div>
            </div>

            {showAddForm && (
              <form
                onSubmit={handleAddManual}
                className="p-4 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <CustomSelect
                    value={newType}
                    onChange={(v) => setNewType(v as StudyItemType)}
                    options={[
                      { value: 'vocab', label: 'Từ vựng' },
                      { value: 'sentence', label: 'Câu thoại' },
                      { value: 'grammar', label: 'Ngữ pháp' },
                    ]}
                    fullWidth
                    size="sm"
                  />
                  <CustomSelect
                    value={newLang}
                    onChange={(v) => setNewLang(v as LearnLang)}
                    options={(['ja', 'en', 'ko', 'zh'] as LearnLang[]).map((c) => ({
                      value: c,
                      label: `${LEARN_LANGUAGES[c].shortLabel} · ${LEARN_LANGUAGES[c].nativeName}`,
                    }))}
                    fullWidth
                    size="sm"
                  />
                  <input
                    type="text"
                    value={newReading}
                    onChange={(e) => setNewReading(e.target.value)}
                    placeholder="Phiên âm / IPA / Pinyin (tùy chọn)"
                    className="kt-input h-8 text-[12.5px]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={newFront}
                    onChange={(e) => setNewFront(e.target.value)}
                    placeholder="Từ vựng / Câu / Mẫu ngữ pháp..."
                    className="kt-input"
                  />
                  <input
                    type="text"
                    required
                    value={newMeaning}
                    onChange={(e) => setNewMeaning(e.target.value)}
                    placeholder="Nghĩa tiếng Việt / ngôn ngữ của bạn..."
                    className="kt-input"
                  />
                </div>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Ghi chú / Ví dụ / Công thức (tùy chọn)..."
                  className="kt-input w-full"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowAddForm(false)} className="kt-btn kt-btn--sm">
                    Hủy
                  </button>
                  <button type="submit" className="kt-btn kt-btn--primary kt-btn--sm">
                    Lưu thẻ
                  </button>
                </div>
              </form>
            )}

            {similarError && <div className="kt-notice kt-notice--danger text-[12.5px]">{similarError}</div>}

            {filteredItems.length === 0 ? (
              <div className="kt-empty py-12">
                <BookOpen className="w-6 h-6 text-[var(--muted)]" strokeWidth={1.5} />
                <p className="m-0 text-[13.5px] text-[var(--muted)] max-w-md">
                  Chưa có thẻ nào. Khi xem video, bấm icon lưu trên từ vựng, câu thoại hoặc cấu trúc ngữ pháp để đưa vào kho ôn tập.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredItems.map((item) => {
                  const due = isItemDue(item);
                  const mastered = isItemMastered(item);
                  const suggestions = similarMap[item.id];
                  return (
                    <div
                      key={item.id}
                      className="p-4 rounded-[12px] bg-[var(--surface)] border border-[var(--border)] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="kt-badge font-mono uppercase">{item.sourceLang}</span>
                            <span className="kt-badge">{item.itemType}</span>
                            {mastered ? (
                              <span className="kt-badge text-emerald-400">Đã thuộc</span>
                            ) : due ? (
                              <span className="kt-badge text-amber-400">Đến hạn</span>
                            ) : null}
                          </div>
                          <div className="text-[17px] font-semibold text-[var(--text)] break-words">
                            {item.front}
                          </div>
                          {item.reading && (
                            <div className="text-[12px] font-mono text-[var(--grammar)]">{item.reading}</div>
                          )}
                          <div className="text-[13.5px] text-[var(--text-secondary)]">{item.meaning}</div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => playStudyAudio(item.front, item.sourceLang, item.audioUrl)}
                            className="kt-icon-btn w-7 h-7"
                            title="Nghe phát âm"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item)}
                            className="kt-icon-btn w-7 h-7 text-[var(--muted)] hover:text-[var(--danger)]"
                            title="Xóa thẻ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {item.contextSentence && (
                        <div className="p-2.5 rounded-[8px] bg-[var(--bg)] border border-[var(--border)] text-[12px] space-y-0.5">
                          <div className="text-[var(--text)]">{item.contextSentence}</div>
                          {item.contextTranslation && (
                            <div className="text-[var(--muted)]">{item.contextTranslation}</div>
                          )}
                        </div>
                      )}

                      {item.note && (
                        <div className="text-[12px] text-[var(--muted)]">{item.note}</div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleLoadSimilar(item)}
                          disabled={similarLoadingId === item.id}
                          className="kt-btn kt-btn--sm text-[12px]"
                        >
                          {similarLoadingId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          {t('studySimilarStructures')}
                        </button>

                        {item.videoId && (
                          <button
                            type="button"
                            onClick={() => onOpenVideoAt(item.videoId!, item.timestampSec)}
                            className="inline-flex items-center gap-1 text-[12px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Video gốc
                          </button>
                        )}
                      </div>

                      {suggestions && suggestions.length > 0 && (
                        <div className="pt-2 border-t border-[var(--border)] space-y-2">
                          <div className="text-[11.5px] font-medium text-[var(--muted)] flex items-center gap-1">
                            <Layers className="w-3.5 h-3.5" /> Cấu trúc tương tự / đồng nghĩa:
                          </div>
                          {suggestions.map((sg, i) => (
                            <div
                              key={i}
                              className="p-2.5 rounded-[8px] bg-[var(--bg)] border border-[var(--border)] text-[12px] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-semibold text-[var(--text)]">{sg.pattern}</span>
                                  {sg.register && <span className="kt-badge">{sg.register}</span>}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSaveItem({
                                      itemType: 'grammar',
                                      sourceLang: item.sourceLang,
                                      targetLang,
                                      front: sg.pattern,
                                      reading: sg.formula,
                                      meaning: sg.meaning,
                                      note: sg.difference,
                                      contextSentence: sg.example,
                                      contextTranslation: sg.exampleTranslation,
                                    })
                                  }
                                  className="kt-btn kt-btn--sm text-[11px]"
                                >
                                  Lưu
                                </button>
                              </div>
                              <div className="text-[var(--text-secondary)]">{sg.meaning}</div>
                              <div className="text-[var(--muted)]">{sg.difference}</div>
                              {sg.example && (
                                <div className="text-[var(--text)] pt-0.5">
                                  VD: {sg.example} — <span className="text-[var(--muted)]">{sg.exampleTranslation}</span>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'flashcard' && (
          <FlashcardPractice
            items={filteredItems}
            allItems={items}
            apiKey={apiKey}
            geminiModel={geminiModel}
            targetLang={targetLang}
            onReview={onReviewItem}
            onOpenVideoAt={onOpenVideoAt}
            onOpenSettings={onOpenSettings}
          />
        )}

        {activeTab === 'cloze' && (
          <ClozePractice
            items={filteredItems}
            allItems={items}
            apiKey={apiKey}
            geminiModel={geminiModel}
            targetLang={targetLang}
            onReview={onReviewItem}
            onOpenVideoAt={onOpenVideoAt}
            onOpenSettings={onOpenSettings}
          />
        )}

        {activeTab === 'translate' && (
          <TranslateSpeakPractice
            items={filteredItems}
            allItems={items}
            apiKey={apiKey}
            geminiModel={geminiModel}
            targetLang={targetLang}
            onReview={onReviewItem}
            onOpenVideoAt={onOpenVideoAt}
            onOpenSettings={onOpenSettings}
          />
        )}

        {activeTab === 'builder' && (
          <BuilderDictationPractice
            items={filteredItems}
            allItems={items}
            apiKey={apiKey}
            geminiModel={geminiModel}
            targetLang={targetLang}
            onReview={onReviewItem}
            onOpenVideoAt={onOpenVideoAt}
            onOpenSettings={onOpenSettings}
          />
        )}

        {activeTab === 'quiz' && (
          <QuizPractice
            items={filteredItems}
            allItems={items}
            apiKey={apiKey}
            geminiModel={geminiModel}
            targetLang={targetLang}
            onReview={onReviewItem}
            onOpenVideoAt={onOpenVideoAt}
            onOpenSettings={onOpenSettings}
          />
        )}
      </div>
    </div>
  );
};
