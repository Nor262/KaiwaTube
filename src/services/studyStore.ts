import type { FsrsState, ReviewRating, StudyItem } from '../types';
import { getAuthToken } from './api';
import { createInitialFsrsState } from './srsEngine';
import { buildStudyItemKey } from './studyExerciseEngine';

const ITEMS_STORAGE_KEY = 'kaiwatube_study_items_v1';
const REVIEWS_STORAGE_KEY = 'kaiwatube_study_reviews_v1';

export function loadLocalStudyData(): { items: StudyItem[]; reviewDates: string[] } {
  try {
    const rawItems = localStorage.getItem(ITEMS_STORAGE_KEY);
    const rawReviews = localStorage.getItem(REVIEWS_STORAGE_KEY);
    const items = rawItems ? JSON.parse(rawItems) : [];
    const reviewDates = rawReviews ? JSON.parse(rawReviews) : [];
    return {
      items: Array.isArray(items) ? items : [],
      reviewDates: Array.isArray(reviewDates) ? reviewDates : [],
    };
  } catch {
    return { items: [], reviewDates: [] };
  }
}

export function saveLocalStudyData(items: StudyItem[], reviewDates: string[]): void {
  try {
    localStorage.setItem(ITEMS_STORAGE_KEY, JSON.stringify(items.slice(0, 1000)));
    localStorage.setItem(REVIEWS_STORAGE_KEY, JSON.stringify(reviewDates.slice(-2000)));
  } catch {}
}

export function mergeGuestAndServerItems(
  guestItems: StudyItem[],
  serverItems: StudyItem[]
): StudyItem[] {
  const byKey = new Map<string, StudyItem>();
  for (const s of serverItems) {
    byKey.set(s.itemKey || s.id, s);
  }
  for (const g of guestItems) {
    const key = g.itemKey || buildStudyItemKey(g.itemType, g.sourceLang, g.front);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...g, itemKey: key, id: key });
    } else if ((g.fsrs?.reps || 0) > (existing.fsrs?.reps || 0)) {
      byKey.set(key, { ...existing, fsrs: g.fsrs });
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function createDraftStudyItem(
  draft: Omit<StudyItem, 'id' | 'itemKey' | 'fsrs' | 'createdAt' | 'updatedAt'>
): StudyItem {
  const now = new Date().toISOString();
  const itemKey = buildStudyItemKey(draft.itemType, draft.sourceLang, draft.front);
  return {
    ...draft,
    id: itemKey,
    itemKey,
    fsrs: createInitialFsrsState(),
    createdAt: now,
    updatedAt: now,
  };
}

async function studyApiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function fetchStudyDataApi(): Promise<{
  items: StudyItem[];
  reviewDates: string[];
}> {
  return studyApiFetch('/api/study-items');
}

export async function upsertStudyItemApi(item: StudyItem): Promise<StudyItem> {
  const data = await studyApiFetch<{ item: StudyItem }>('/api/study-items', {
    method: 'POST',
    body: JSON.stringify(item),
  });
  return data.item;
}

export async function syncGuestStudyItemsApi(items: StudyItem[]): Promise<{
  items: StudyItem[];
  reviewDates: string[];
}> {
  return studyApiFetch('/api/study-items/sync', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

export async function recordStudyReviewApi(
  serverId: number,
  patch: { fsrs?: FsrsState; rating?: ReviewRating; meaning?: string; note?: string; reading?: string }
): Promise<StudyItem> {
  const data = await studyApiFetch<{ item: StudyItem }>(`/api/study-items/${serverId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.item;
}

export async function deleteStudyItemApi(serverId: number): Promise<void> {
  await studyApiFetch(`/api/study-items/${serverId}`, { method: 'DELETE' });
}
