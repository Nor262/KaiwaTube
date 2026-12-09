import type { IncomingMessage, ServerResponse } from 'node:http';
import { getDb, normalizeDbTimestamp } from './db.js';
import { getAuthUser } from './auth.js';
import { getRequestUrl, readJsonBody, sendJson } from './httpUtils.js';
import {
  SlidingWindowRateLimiter,
  enforceRateLimit,
  getClientIp,
  isSafeHttpUrl,
  isValidYouTubeVideoId,
  parsePositiveIntId,
  sanitizeText,
} from './security.js';
import { isValidLearnLang, isValidUiLang } from '../src/i18n/languages.js';

const ALLOWED_STUDY_TYPES = new Set(['vocab', 'sentence', 'grammar']);
const studyWriteLimiter = new SlidingWindowRateLimiter(120, 60 * 1000);

function defaultFsrsJson(): string {
  return JSON.stringify({
    due: new Date().toISOString(),
    stability: 0,
    difficulty: 0,
    reps: 0,
    lapses: 0,
    state: 0,
  });
}

function safeParseFsrs(raw: string | null | undefined) {
  try {
    const p = JSON.parse(raw || '{}');
    if (p && typeof p === 'object' && typeof p.due === 'string') {
      return {
        due: p.due,
        stability: Number(p.stability) || 0,
        difficulty: Number(p.difficulty) || 0,
        reps: Math.max(0, Math.floor(Number(p.reps) || 0)),
        lapses: Math.max(0, Math.floor(Number(p.lapses) || 0)),
        state: Math.max(0, Math.floor(Number(p.state) || 0)),
        lastReview: typeof p.lastReview === 'string' ? p.lastReview : undefined,
      };
    }
  } catch {}
  return JSON.parse(defaultFsrsJson());
}

function serializeStudyRow(r: Record<string, any>) {
  return {
    id: r.item_key,
    serverId: Number(r.id),
    itemKey: r.item_key,
    itemType: r.item_type,
    sourceLang: isValidLearnLang(r.source_lang) ? r.source_lang : 'ja',
    targetLang: isValidUiLang(r.target_lang) ? r.target_lang : 'vi',
    front: r.front,
    reading: r.reading || undefined,
    meaning: r.meaning,
    pos: r.pos || undefined,
    note: r.note || undefined,
    contextSentence: r.context_sentence || undefined,
    contextTranslation: r.context_translation || undefined,
    audioUrl: r.audio_url || undefined,
    videoId: r.video_id || undefined,
    videoTitle: r.video_title || undefined,
    timestampSec: Number(r.timestamp_sec) || 0,
    fsrs: safeParseFsrs(r.fsrs_json),
    createdAt: normalizeDbTimestamp(r.created_at),
    updatedAt: normalizeDbTimestamp(r.updated_at),
  };
}

function validateStudyPayload(raw: any) {
  const itemType = String(raw?.itemType || '').trim();
  if (!ALLOWED_STUDY_TYPES.has(itemType)) return null;

  const sourceLang = isValidLearnLang(raw?.sourceLang) ? raw.sourceLang : 'ja';
  const targetLang = isValidUiLang(raw?.targetLang) ? raw.targetLang : 'vi';
  const front = sanitizeText(raw?.front, 500, { preserveNewlines: true });
  const meaning = sanitizeText(raw?.meaning, 600, { preserveNewlines: true });
  if (!front || !meaning) return null;

  const itemKey =
    sanitizeText(raw?.itemKey, 240) ||
    `${itemType}:${sourceLang}:${front.toLowerCase().slice(0, 180)}`;

  const reading = sanitizeText(raw?.reading, 300);
  const pos = sanitizeText(raw?.pos, 60);
  const note = sanitizeText(raw?.note, 1000, { preserveNewlines: true });
  const contextSentence = sanitizeText(raw?.contextSentence, 600);
  const contextTranslation = sanitizeText(raw?.contextTranslation, 600);
  const rawAudio = String(raw?.audioUrl || '').trim();
  const audioUrl = rawAudio ? isSafeHttpUrl(rawAudio) : '';
  const rawVid = String(raw?.videoId || '').trim();
  const videoId = isValidYouTubeVideoId(rawVid) ? rawVid : '';
  const videoTitle = sanitizeText(raw?.videoTitle, 200);
  const rawTs = Number(raw?.timestampSec);
  const timestampSec = Number.isFinite(rawTs) ? Math.max(0, Math.min(86400 * 7, rawTs)) : 0;
  const fsrsObj = raw?.fsrs && typeof raw.fsrs === 'object' ? raw.fsrs : null;
  const fsrsJson = fsrsObj ? JSON.stringify(safeParseFsrs(JSON.stringify(fsrsObj))) : defaultFsrsJson();

  return {
    itemKey,
    itemType,
    sourceLang,
    targetLang,
    front,
    reading,
    meaning,
    pos,
    note,
    contextSentence,
    contextTranslation,
    audioUrl,
    videoId,
    videoTitle,
    timestampSec,
    fsrsJson,
  };
}

export async function handleStudyRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith('/api/study-items')) return false;

  const db = await getDb();
  const itemsTable = db.table('study_items');
  const logsTable = db.table('study_review_logs');
  const method = (req.method || 'GET').toUpperCase();
  const url = getRequestUrl(req);
  const clientIp = getClientIp(req);

  const user = await getAuthUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Vui lòng đăng nhập để đồng bộ Phòng Ôn tập.' });
    return true;
  }

  // 1. GET /api/study-items
  if (pathname === '/api/study-items' && method === 'GET') {
    const langFilter = (url.searchParams.get('lang') || '').trim();
    const typeFilter = (url.searchParams.get('type') || '').trim();

    const conditions = ['user_id = ?'];
    const params: any[] = [user.id];
    if (langFilter && isValidLearnLang(langFilter)) {
      conditions.push('source_lang = ?');
      params.push(langFilter);
    }
    if (typeFilter && ALLOWED_STUDY_TYPES.has(typeFilter)) {
      conditions.push('item_type = ?');
      params.push(typeFilter);
    }

    const rows = await db.queryAll<Record<string, any>>(
      `SELECT id, item_key, item_type, source_lang, target_lang, front, reading, meaning, pos, note,
              context_sentence, context_translation, audio_url, video_id, video_title, timestamp_sec,
              fsrs_json, created_at, updated_at
       FROM ${itemsTable}
       WHERE ${conditions.join(' AND ')}
       ORDER BY updated_at DESC LIMIT 1000`,
      params
    );

    const logRows = await db.queryAll<{ reviewed_at: any }>(
      `SELECT reviewed_at FROM ${logsTable}
       WHERE user_id = ?
       ORDER BY reviewed_at DESC LIMIT 2000`,
      [user.id]
    );

    sendJson(res, 200, {
      items: rows.map(serializeStudyRow),
      reviewDates: logRows.map((l) => normalizeDbTimestamp(l.reviewed_at)),
    });
    return true;
  }

  // 2. POST /api/study-items (create/upsert 1 study item)
  if (pathname === '/api/study-items' && method === 'POST') {
    if (!enforceRateLimit(studyWriteLimiter, `study:${clientIp}:${user.id}`, res)) return true;
    const body = await readJsonBody(req, 64 * 1024);
    const v = validateStudyPayload(body);
    if (!v) {
      sendJson(res, 400, { error: 'Dữ liệu thẻ học không hợp lệ (thiếu nội dung hoặc nghĩa).' });
      return true;
    }

    await db.execute(
      `INSERT INTO ${itemsTable} (
         user_id, item_key, item_type, source_lang, target_lang, front, reading, meaning, pos, note,
         context_sentence, context_translation, audio_url, video_id, video_title, timestamp_sec, fsrs_json, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(user_id, item_key) DO UPDATE SET
         target_lang = excluded.target_lang,
         reading = CASE WHEN excluded.reading <> '' THEN excluded.reading ELSE ${itemsTable}.reading END,
         meaning = excluded.meaning,
         pos = CASE WHEN excluded.pos <> '' THEN excluded.pos ELSE ${itemsTable}.pos END,
         note = CASE WHEN excluded.note <> '' THEN excluded.note ELSE ${itemsTable}.note END,
         context_sentence = CASE WHEN excluded.context_sentence <> '' THEN excluded.context_sentence ELSE ${itemsTable}.context_sentence END,
         context_translation = CASE WHEN excluded.context_translation <> '' THEN excluded.context_translation ELSE ${itemsTable}.context_translation END,
         audio_url = CASE WHEN excluded.audio_url <> '' THEN excluded.audio_url ELSE ${itemsTable}.audio_url END,
         video_id = CASE WHEN excluded.video_id <> '' THEN excluded.video_id ELSE ${itemsTable}.video_id END,
         video_title = CASE WHEN excluded.video_title <> '' THEN excluded.video_title ELSE ${itemsTable}.video_title END,
         timestamp_sec = CASE WHEN excluded.timestamp_sec > 0 THEN excluded.timestamp_sec ELSE ${itemsTable}.timestamp_sec END,
         updated_at = CURRENT_TIMESTAMP`,
      [
        user.id, v.itemKey, v.itemType, v.sourceLang, v.targetLang, v.front, v.reading, v.meaning,
        v.pos, v.note, v.contextSentence, v.contextTranslation, v.audioUrl, v.videoId, v.videoTitle,
        v.timestampSec, v.fsrsJson,
      ]
    );

    const saved = await db.queryOne<Record<string, any>>(
      `SELECT id, item_key, item_type, source_lang, target_lang, front, reading, meaning, pos, note,
              context_sentence, context_translation, audio_url, video_id, video_title, timestamp_sec,
              fsrs_json, created_at, updated_at
       FROM ${itemsTable} WHERE user_id = ? AND item_key = ?`,
      [user.id, v.itemKey]
    );

    sendJson(res, 200, { item: saved ? serializeStudyRow(saved) : null });
    return true;
  }

  // 3. POST /api/study-items/sync (merge guest localStorage items onto account)
  if (pathname === '/api/study-items/sync' && method === 'POST') {
    if (!enforceRateLimit(studyWriteLimiter, `study:${clientIp}:${user.id}`, res)) return true;
    const body = await readJsonBody<{ items?: unknown[] }>(req, 1024 * 1024);
    const rawItems = Array.isArray(body.items) ? body.items.slice(0, 300) : [];

    for (const raw of rawItems) {
      const v = validateStudyPayload(raw);
      if (!v) continue;
      await db.execute(
        `INSERT INTO ${itemsTable} (
           user_id, item_key, item_type, source_lang, target_lang, front, reading, meaning, pos, note,
           context_sentence, context_translation, audio_url, video_id, video_title, timestamp_sec, fsrs_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(user_id, item_key) DO NOTHING`,
        [
          user.id, v.itemKey, v.itemType, v.sourceLang, v.targetLang, v.front, v.reading, v.meaning,
          v.pos, v.note, v.contextSentence, v.contextTranslation, v.audioUrl, v.videoId, v.videoTitle,
          v.timestampSec, v.fsrsJson,
        ]
      );
    }

    const rows = await db.queryAll<Record<string, any>>(
      `SELECT id, item_key, item_type, source_lang, target_lang, front, reading, meaning, pos, note,
              context_sentence, context_translation, audio_url, video_id, video_title, timestamp_sec,
              fsrs_json, created_at, updated_at
       FROM ${itemsTable} WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1000`,
      [user.id]
    );
    const logRows = await db.queryAll<{ reviewed_at: any }>(
      `SELECT reviewed_at FROM ${logsTable} WHERE user_id = ? ORDER BY reviewed_at DESC LIMIT 2000`,
      [user.id]
    );

    sendJson(res, 200, {
      items: rows.map(serializeStudyRow),
      reviewDates: logRows.map((l) => normalizeDbTimestamp(l.reviewed_at)),
    });
    return true;
  }

  // 4. PATCH /api/study-items/:id (update note/meaning or record FSRS review)
  const itemMatch = pathname.match(/^\/api\/study-items\/([1-9]\d*)$/);
  if (itemMatch && method === 'PATCH') {
    const id = parsePositiveIntId(itemMatch[1]);
    if (!id) {
      sendJson(res, 400, { error: 'ID thẻ học không hợp lệ.' });
      return true;
    }

    const existing = await db.queryOne<Record<string, any>>(
      `SELECT * FROM ${itemsTable} WHERE id = ? AND user_id = ?`,
      [id, user.id]
    );
    if (!existing) {
      sendJson(res, 404, { error: 'Không tìm thấy thẻ học.' });
      return true;
    }

    const body = await readJsonBody(req, 32 * 1024);
    const meaning =
      body.meaning !== undefined ? sanitizeText(body.meaning, 600, { preserveNewlines: true }) : existing.meaning;
    const note =
      body.note !== undefined ? sanitizeText(body.note, 1000, { preserveNewlines: true }) : existing.note;
    const reading =
      body.reading !== undefined ? sanitizeText(body.reading, 300) : existing.reading;
    const fsrsJson =
      body.fsrs && typeof body.fsrs === 'object'
        ? JSON.stringify(safeParseFsrs(JSON.stringify(body.fsrs)))
        : existing.fsrs_json;

    await db.execute(
      `UPDATE ${itemsTable}
       SET meaning = ?, note = ?, reading = ?, fsrs_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ?`,
      [meaning || existing.meaning, note, reading, fsrsJson, id, user.id]
    );

    const rating = Number(body.rating);
    if (Number.isInteger(rating) && rating >= 1 && rating <= 4) {
      await db.execute(
        `INSERT INTO ${logsTable} (user_id, study_item_id, rating) VALUES (?, ?, ?)`,
        [user.id, id, rating]
      );
    }

    const updated = (await db.queryOne<Record<string, any>>(
      `SELECT id, item_key, item_type, source_lang, target_lang, front, reading, meaning, pos, note,
              context_sentence, context_translation, audio_url, video_id, video_title, timestamp_sec,
              fsrs_json, created_at, updated_at
       FROM ${itemsTable} WHERE id = ? AND user_id = ?`,
      [id, user.id]
    )) as Record<string, any>;

    sendJson(res, 200, { item: serializeStudyRow(updated) });
    return true;
  }

  // 5. DELETE /api/study-items/:id
  if (itemMatch && method === 'DELETE') {
    const id = parsePositiveIntId(itemMatch[1]);
    if (!id) {
      sendJson(res, 400, { error: 'ID thẻ học không hợp lệ.' });
      return true;
    }
    const info = await db.execute(
      `DELETE FROM ${itemsTable} WHERE id = ? AND user_id = ?`,
      [id, user.id]
    );
    if (!info.changes) {
      sendJson(res, 404, { error: 'Không tìm thấy thẻ học.' });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}
