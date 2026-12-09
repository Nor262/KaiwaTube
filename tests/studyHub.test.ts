import { describe, expect, test } from 'bun:test';
import {
  computeStudyStats,
  computeStudyStreak,
  createInitialFsrsState,
  isItemDue,
  isItemMastered,
  previewNextIntervals,
  scheduleFsrsReview,
} from '../src/services/srsEngine';
import {
  buildInstantClozeQuestion,
  buildParticleDrillQuestion,
  buildQuizQuestion,
  buildScrambleQuestion,
  buildStudyItemKey,
  evaluateTranslationMatch,
  exportStudyItemsToAnkiTsv,
} from '../src/services/studyExerciseEngine';
import { createDraftStudyItem, mergeGuestAndServerItems } from '../src/services/studyStore';
import type { StudyItem } from '../src/types';

function makeItem(overrides: Partial<StudyItem> = {}): StudyItem {
  const base = createDraftStudyItem({
    itemType: overrides.itemType || 'vocab',
    sourceLang: overrides.sourceLang || 'ja',
    targetLang: overrides.targetLang || 'vi',
    front: overrides.front || '約束',
    reading: overrides.reading ?? 'やくそく',
    meaning: overrides.meaning || 'lời hứa',
    contextSentence: overrides.contextSentence,
    contextTranslation: overrides.contextTranslation,
    note: overrides.note,
  });
  return { ...base, ...overrides };
}

describe('srsEngine', () => {
  test('createInitialFsrsState creates due card with 0 reps', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const fsrs = createInitialFsrsState(now);
    expect(fsrs.reps).toBe(0);
    expect(fsrs.lapses).toBe(0);
    expect(fsrs.due).toBe(now.toISOString());
  });

  test('scheduleFsrsReview handles ratings 1..4 and updates reps & due', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    const initial = createInitialFsrsState(now);

    const again = scheduleFsrsReview(initial, 1, now);
    const hard = scheduleFsrsReview(initial, 2, now);
    const good = scheduleFsrsReview(initial, 3, now);
    const easy = scheduleFsrsReview(initial, 4, now);

    expect(again.nextFsrs.reps).toBe(1);
    expect(good.nextFsrs.reps).toBe(1);
    expect(easy.nextFsrs.reps).toBe(1);
    expect(new Date(easy.nextFsrs.due).getTime()).toBeGreaterThanOrEqual(
      new Date(good.nextFsrs.due).getTime()
    );
    expect(new Date(hard.nextFsrs.due).getTime()).toBeGreaterThan(now.getTime());

    const previews = previewNextIntervals(initial, now);
    expect(typeof previews[1]).toBe('string');
    expect(typeof previews[2]).toBe('string');
    expect(typeof previews[3]).toBe('string');
    expect(typeof previews[4]).toBe('string');
  });

  test('isItemDue, isItemMastered, computeStudyStreak & computeStudyStats', () => {
    const now = new Date('2026-12-09T12:00:00.000Z');
    const dueItem = makeItem({
      sourceLang: 'ja',
      fsrs: createInitialFsrsState(new Date('2026-12-09T11:00:00.000Z')),
    });
    const masteredItem = makeItem({
      front: '食べる',
      sourceLang: 'en',
      fsrs: {
        due: '2026-12-25T12:00:00.000Z',
        stability: 20,
        difficulty: 4,
        reps: 5,
        lapses: 0,
        state: 2,
      },
    });

    expect(isItemDue(dueItem, now)).toBe(true);
    expect(isItemDue(masteredItem, now)).toBe(false);
    expect(isItemMastered(dueItem)).toBe(false);
    expect(isItemMastered(masteredItem)).toBe(true);

    const streak = computeStudyStreak(
      ['2026-12-07T08:00:00.000Z', '2026-12-08T08:00:00.000Z', '2026-12-09T09:00:00.000Z'],
      now
    );
    expect(streak.streakDays).toBe(3);
    expect(streak.reviewedToday).toBe(1);

    const stats = computeStudyStats(
      [dueItem, masteredItem],
      ['2026-12-09T09:00:00.000Z'],
      now
    );
    expect(stats.totalItems).toBe(2);
    expect(stats.dueToday).toBe(1);
    expect(stats.masteredCount).toBe(1);
    expect(stats.byLang.ja.due).toBe(1);
    expect(stats.byLang.en.mastered).toBe(1);
  });
});

describe('studyExerciseEngine', () => {
  test('buildStudyItemKey normalizes type, lang and front', () => {
    expect(buildStudyItemKey('vocab', 'en', '  Hello World  ')).toBe('vocab:en:hello world');
  });

  test('buildInstantClozeQuestion blanks target word and includes choices', () => {
    const item = makeItem({
      front: '約束',
      contextSentence: '友達と約束をしました。',
      contextTranslation: 'Tôi đã hứa với bạn.',
    });
    const pool = [
      item,
      makeItem({ front: '時間', meaning: 'thời gian' }),
      makeItem({ front: '仕事', meaning: 'công việc' }),
      makeItem({ front: '天気', meaning: 'thời tiết' }),
    ];
    const q = buildInstantClozeQuestion(item, pool);
    expect(q.answer).toBe('約束');
    expect(q.promptBefore + q.answer + q.promptAfter).toBe('友達と約束をしました。');
    expect(q.choices).toContain('約束');
    expect(q.choices.length).toBe(4);
  });

  test('buildParticleDrillQuestion detects particles across JA, KO, EN, ZH', () => {
    const ja = buildParticleDrillQuestion(
      makeItem({ itemType: 'sentence', sourceLang: 'ja', front: '私は学校に行きます。' })
    );
    expect(ja).not.toBeNull();
    expect(['は', 'に']).toContain(ja!.answer);
    expect(ja!.choices).toContain(ja!.answer);

    const ko = buildParticleDrillQuestion(
      makeItem({ itemType: 'sentence', sourceLang: 'ko', front: '저는 학교에 갑니다.' })
    );
    expect(ko).not.toBeNull();
    expect(['는', '에']).toContain(ko!.answer);

    const en = buildParticleDrillQuestion(
      makeItem({ itemType: 'sentence', sourceLang: 'en', front: 'She went to the park.' })
    );
    expect(en).not.toBeNull();
    expect(['to', 'the']).toContain(en!.answer);

    const zh = buildParticleDrillQuestion(
      makeItem({ itemType: 'sentence', sourceLang: 'zh', front: '我的朋友在家看书。' })
    );
    expect(zh).not.toBeNull();
    expect(['的', '在']).toContain(zh!.answer);
  });

  test('buildScrambleQuestion & evaluateTranslationMatch & buildQuizQuestion & Anki TSV', () => {
    const sent = makeItem({
      itemType: 'sentence',
      sourceLang: 'en',
      front: 'I like learning languages',
      reading: '',
      meaning: 'Tôi thích học ngôn ngữ',
    });
    const pool = [
      sent,
      makeItem({ itemType: 'vocab', sourceLang: 'en', front: 'apple', meaning: 'táo' }),
      makeItem({ itemType: 'vocab', sourceLang: 'en', front: 'book', meaning: 'sách' }),
      makeItem({ itemType: 'vocab', sourceLang: 'en', front: 'coffee', meaning: 'cà phê' }),
    ];

    const scramble = buildScrambleQuestion(sent, pool, true);
    expect(scramble.expectedTokens).toEqual(['I', 'like', 'learning', 'languages']);
    expect(scramble.shuffledTokens.length).toBeGreaterThanOrEqual(4);

    expect(evaluateTranslationMatch('i like learning languages!', 'I like learning languages.', 'en')).toEqual({
      score: 100,
      exact: true,
    });
    const partial = evaluateTranslationMatch('I like languages', 'I like learning languages', 'en');
    expect(partial.exact).toBe(false);
    expect(partial.score).toBeGreaterThan(50);

    const quiz = buildQuizQuestion(sent, pool);
    expect(quiz.correctAnswer).toBe('Tôi thích học ngôn ngữ');
    expect(quiz.options).toContain('Tôi thích học ngôn ngữ');
    expect(quiz.options.length).toBe(4);

    const tsv = exportStudyItemsToAnkiTsv([sent]);
    expect(tsv).toContain('I like learning languages\t\tTôi thích học ngôn ngữ');
    expect(tsv).toContain('kaiwatube en sentence');
  });
});

describe('studyStore mergeGuestAndServerItems', () => {
  test('merges guest and server items and keeps higher fsrs.reps', () => {
    const guestOnly = makeItem({ front: '猫', meaning: 'mèo' });
    const sharedGuest = makeItem({
      front: '犬',
      meaning: 'chó',
      fsrs: { ...createInitialFsrsState(), reps: 4 },
    });
    const sharedServer = makeItem({
      serverId: 42,
      front: '犬',
      meaning: 'chó',
      fsrs: { ...createInitialFsrsState(), reps: 1 },
    });

    const merged = mergeGuestAndServerItems([guestOnly, sharedGuest], [sharedServer]);
    expect(merged.length).toBe(2);
    const dog = merged.find((m) => m.front === '犬');
    expect(dog?.serverId).toBe(42);
    expect(dog?.fsrs.reps).toBe(4);
  });
});
