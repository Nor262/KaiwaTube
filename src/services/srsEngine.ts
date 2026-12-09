import { fsrs, createEmptyCard, Rating, type Card as FSRSCard, type State } from 'ts-fsrs';
import type { LearnLang } from '../i18n/languages';
import type { FsrsState, ReviewRating, StudyItem, StudyStats } from '../types';

const scheduler = fsrs();

export function createInitialFsrsState(now = new Date()): FsrsState {
  const card = createEmptyCard(now);
  return {
    due: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
  };
}

function toFsrsCard(state: FsrsState): FSRSCard {
  return {
    due: new Date(state.due),
    stability: state.stability,
    difficulty: state.difficulty,
    scheduled_days: 0,
    learning_steps: 0,
    reps: state.reps,
    lapses: state.lapses,
    state: state.state as State,
    last_review: state.lastReview ? new Date(state.lastReview) : undefined,
  };
}

function toRatingEnum(rating: ReviewRating) {
  if (rating === 1) return Rating.Again;
  if (rating === 2) return Rating.Hard;
  if (rating === 3) return Rating.Good;
  return Rating.Easy;
}

export function formatIntervalLabel(days: number, due: Date, now: Date): string {
  const diffMin = Math.max(1, Math.round((due.getTime() - now.getTime()) / 60_000));
  if (diffMin < 60) return `${diffMin}p`;
  if (diffMin < 60 * 24) return `${Math.round(diffMin / 60)}h`;
  const d = Math.max(1, Math.round(days));
  if (d < 30) return `${d}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${(d / 365).toFixed(1)}y`;
}

export function scheduleFsrsReview(
  current: FsrsState,
  rating: ReviewRating,
  now = new Date()
): { nextFsrs: FsrsState; scheduledDays: number; label: string } {
  const record = scheduler.repeat(toFsrsCard(current), now);
  const chosen = record[toRatingEnum(rating)];
  const nextFsrs: FsrsState = {
    due: chosen.card.due.toISOString(),
    stability: chosen.card.stability,
    difficulty: chosen.card.difficulty,
    reps: chosen.card.reps,
    lapses: chosen.card.lapses,
    state: chosen.card.state,
    lastReview: now.toISOString(),
  };
  return {
    nextFsrs,
    scheduledDays: chosen.card.scheduled_days,
    label: formatIntervalLabel(chosen.card.scheduled_days, chosen.card.due, now),
  };
}

export function previewNextIntervals(
  current: FsrsState,
  now = new Date()
): Record<ReviewRating, string> {
  const record = scheduler.repeat(toFsrsCard(current), now);
  return {
    1: formatIntervalLabel(record[Rating.Again].card.scheduled_days, record[Rating.Again].card.due, now),
    2: formatIntervalLabel(record[Rating.Hard].card.scheduled_days, record[Rating.Hard].card.due, now),
    3: formatIntervalLabel(record[Rating.Good].card.scheduled_days, record[Rating.Good].card.due, now),
    4: formatIntervalLabel(record[Rating.Easy].card.scheduled_days, record[Rating.Easy].card.due, now),
  };
}

export function isItemDue(item: StudyItem, now = new Date()): boolean {
  const dueMs = new Date(item.fsrs.due).getTime();
  return !Number.isFinite(dueMs) || dueMs <= now.getTime();
}

export function isItemMastered(item: StudyItem): boolean {
  return item.fsrs.state === 2 && item.fsrs.stability >= 14;
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStudyStreak(reviewDates: string[], now = new Date()): {
  streakDays: number;
  reviewedToday: number;
} {
  const todayKey = toDayKey(now);
  const daySet = new Set<string>();
  let reviewedToday = 0;

  for (const iso of reviewDates) {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toDayKey(dt);
    daySet.add(key);
    if (key === todayKey) reviewedToday++;
  }

  let streakDays = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!daySet.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (daySet.has(toDayKey(cursor))) {
    streakDays++;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { streakDays, reviewedToday };
}

export function computeStudyStats(
  items: StudyItem[],
  reviewDates: string[],
  now = new Date()
): StudyStats {
  const byLang: Record<LearnLang, { total: number; due: number; mastered: number }> = {
    ja: { total: 0, due: 0, mastered: 0 },
    en: { total: 0, due: 0, mastered: 0 },
    ko: { total: 0, due: 0, mastered: 0 },
    zh: { total: 0, due: 0, mastered: 0 },
  };

  let dueToday = 0;
  let masteredCount = 0;

  for (const item of items) {
    const bucket = byLang[item.sourceLang] || byLang.ja;
    bucket.total++;
    if (isItemDue(item, now)) {
      dueToday++;
      bucket.due++;
    }
    if (isItemMastered(item)) {
      masteredCount++;
      bucket.mastered++;
    }
  }

  const { streakDays, reviewedToday } = computeStudyStreak(reviewDates, now);
  return {
    totalItems: items.length,
    dueToday,
    masteredCount,
    reviewedToday,
    streakDays,
    byLang,
  };
}
