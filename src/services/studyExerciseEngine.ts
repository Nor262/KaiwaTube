import type { LearnLang } from '../i18n/languages';
import type { StudyItem, StudyItemType } from '../types';
import { tokenizeForLang } from './multiLangTokenizer';

export function buildStudyItemKey(
  itemType: StudyItemType,
  sourceLang: LearnLang,
  front: string
): string {
  return `${itemType}:${sourceLang}:${front.trim().toLowerCase().slice(0, 180)}`;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface ClozeQuestion {
  promptBefore: string;
  promptAfter: string;
  answer: string;
  hint: string;
  translation: string;
  choices: string[];
}

export function buildInstantClozeQuestion(
  item: StudyItem,
  pool: StudyItem[]
): ClozeQuestion {
  const sourceSentence = (item.contextSentence || item.front || '').trim();
  const translation = item.contextTranslation || item.meaning || '';
  let answer = item.front.trim();
  let matchIdx = -1;

  if (item.itemType !== 'sentence' && sourceSentence.length > answer.length) {
    matchIdx =
      item.sourceLang === 'en'
        ? sourceSentence.toLowerCase().indexOf(answer.toLowerCase())
        : sourceSentence.indexOf(answer);
    if (matchIdx !== -1) {
      answer = sourceSentence.slice(matchIdx, matchIdx + answer.length);
    }
  }

  if (matchIdx === -1) {
    const tokens = tokenizeForLang(sourceSentence, item.sourceLang)
      .filter((t) => !t.isPunct && t.text.trim().length > 0);
    const sorted = [...tokens].sort((a, b) => b.text.length - a.text.length);
    const chosen = sorted[0]?.text || sourceSentence;
    answer = chosen;
    matchIdx = sourceSentence.indexOf(chosen);
  }

  const promptBefore = matchIdx >= 0 ? sourceSentence.slice(0, matchIdx) : '';
  const promptAfter = matchIdx >= 0 ? sourceSentence.slice(matchIdx + answer.length) : '';

  const distractors = pool
    .filter(
      (p) =>
        p.sourceLang === item.sourceLang &&
        p.front.trim() &&
        p.front.trim().toLowerCase() !== answer.toLowerCase()
    )
    .map((p) => p.front.trim());

  const uniqueDistractors = Array.from(new Set(distractors)).slice(0, 12);
  const picked = shuffleArray(uniqueDistractors).slice(0, 3);
  const choices = shuffleArray([answer, ...picked]);

  return {
    promptBefore,
    promptAfter,
    answer,
    hint: item.reading || item.pos || '',
    translation,
    choices,
  };
}

const PARTICLES_BY_LANG: Record<LearnLang, string[]> = {
  ja: ['は', 'が', 'を', 'に', 'で', 'へ', 'と', 'から', 'まで', 'の', 'も', 'よ', 'ね'],
  ko: ['은', '는', '이', '가', '을', '를', '에', '에서', '으로', '로', '와', '과', '도', '의'],
  en: ['in', 'on', 'at', 'to', 'for', 'with', 'by', 'from', 'of', 'about', 'a', 'an', 'the'],
  zh: ['的', '得', '地', '了', '着', '过', '把', '被', '在', '给', '比', '吗', '呢'],
};

export interface ParticleDrillQuestion {
  promptBefore: string;
  promptAfter: string;
  answer: string;
  translation: string;
  choices: string[];
}

export function buildParticleDrillQuestion(item: StudyItem): ParticleDrillQuestion | null {
  const sentence = (item.contextSentence || item.front || '').trim();
  if (!sentence) return null;

  const markers = PARTICLES_BY_LANG[item.sourceLang] || PARTICLES_BY_LANG.ja;
  const tokens = tokenizeForLang(sentence, item.sourceLang);

  let matchStart = -1;
  let matchAnswer = '';

  if (item.sourceLang === 'en') {
    let cursor = 0;
    for (const tok of tokens) {
      const idx = sentence.indexOf(tok.text, cursor);
      if (idx === -1) continue;
      const lower = tok.text.toLowerCase();
      if (!tok.isPunct && markers.includes(lower)) {
        matchStart = idx;
        matchAnswer = tok.text;
        break;
      }
      cursor = idx + tok.text.length;
    }
  } else if (item.sourceLang === 'ko') {
    // Korean particles attach to the end of noun/pronoun blocks (e.g., 저는, 학교에)
    let cursor = 0;
    const sortedMarkers = [...markers].sort((a, b) => b.length - a.length);
    for (const tok of tokens) {
      const idx = sentence.indexOf(tok.text, cursor);
      if (idx === -1) continue;
      if (!tok.isPunct && tok.text.length >= 2) {
        const hit = sortedMarkers.find((m) => tok.text.endsWith(m) && tok.text.length > m.length);
        if (hit) {
          matchStart = idx + tok.text.length - hit.length;
          matchAnswer = hit;
          break;
        }
      }
      cursor = idx + tok.text.length;
    }
  } else {
    // JA & ZH: prefer exact token match, or for ZH also match particle inside segmented chunk (e.g. 我的, 在家)
    let cursor = 0;
    const sortedMarkers = [...markers].sort((a, b) => b.length - a.length);
    for (const tok of tokens) {
      const idx = sentence.indexOf(tok.text, cursor);
      if (idx === -1) continue;
      if (!tok.isPunct) {
        if (sortedMarkers.includes(tok.text)) {
          matchStart = idx;
          matchAnswer = tok.text;
          break;
        }
        if (item.sourceLang === 'zh' && tok.text.length >= 2) {
          const hit = sortedMarkers.find(
            (m) => tok.text.endsWith(m) || tok.text.startsWith(m)
          );
          if (hit) {
            const subIdx = tok.text.indexOf(hit);
            matchStart = idx + subIdx;
            matchAnswer = hit;
            break;
          }
        }
      }
      cursor = idx + tok.text.length;
    }
  }

  if (matchStart === -1 || !matchAnswer) return null;

  const normalizedAns = item.sourceLang === 'en' ? matchAnswer.toLowerCase() : matchAnswer;
  const distractors = shuffleArray(
    markers.filter((m) => m !== normalizedAns)
  ).slice(0, 3);

  return {
    promptBefore: sentence.slice(0, matchStart),
    promptAfter: sentence.slice(matchStart + matchAnswer.length),
    answer: matchAnswer,
    translation: item.contextTranslation || item.meaning || '',
    choices: shuffleArray([matchAnswer, ...distractors]),
  };
}

export interface ScrambleQuestion {
  sentence: string;
  translation: string;
  expectedTokens: string[];
  shuffledTokens: Array<{ id: string; text: string }>;
}

export function buildScrambleQuestion(
  item: StudyItem,
  pool: StudyItem[] = [],
  includeDistractors = false
): ScrambleQuestion {
  const sentence = (item.itemType === 'sentence' ? item.front : item.contextSentence || item.front).trim();
  const translation = item.itemType === 'sentence' ? item.meaning : item.contextTranslation || item.meaning;

  const expectedTokens = tokenizeForLang(sentence, item.sourceLang)
    .filter((t) => !t.isPunct && t.text.trim().length > 0)
    .map((t) => t.text.trim());

  const chunks = expectedTokens.length > 0 ? expectedTokens : [sentence];
  const allTokens: Array<{ id: string; text: string }> = chunks.map((text, idx) => ({
    id: `tok-${idx}-${text}`,
    text,
  }));

  if (includeDistractors) {
    const extra = pool
      .filter((p) => p.sourceLang === item.sourceLang && p.itemType === 'vocab' && !chunks.includes(p.front.trim()))
      .slice(0, 8)
      .map((p) => p.front.trim());
    for (const d of shuffleArray(extra).slice(0, 2)) {
      allTokens.push({ id: `dist-${d}`, text: d });
    }
  }

  return {
    sentence,
    translation,
    expectedTokens: chunks,
    shuffledTokens: shuffleArray(allTokens),
  };
}

function normalizeForCompare(text: string, lang: LearnLang): string {
  const trimmed = String(text || '')
    .trim()
    .replace(/[.,!?;:'"()\[\]{}「」『』【】、。！？…~～]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return lang === 'en' ? trimmed.toLowerCase() : trimmed;
}

export function evaluateTranslationMatch(
  userInput: string,
  expected: string,
  lang: LearnLang
): { score: number; exact: boolean } {
  const a = normalizeForCompare(userInput, lang);
  const b = normalizeForCompare(expected, lang);
  if (!a || !b) return { score: 0, exact: false };
  if (a === b) return { score: 100, exact: true };

  const unitsA = lang === 'en' || lang === 'ko' ? a.split(' ') : Array.from(a.replace(/\s+/g, ''));
  const unitsB = lang === 'en' || lang === 'ko' ? b.split(' ') : Array.from(b.replace(/\s+/g, ''));

  const setB = new Set(unitsB);
  let hits = 0;
  for (const u of unitsA) {
    if (setB.has(u)) hits++;
  }
  const recall = hits / Math.max(1, unitsB.length);
  const precision = hits / Math.max(1, unitsA.length);
  const f1 = recall + precision > 0 ? (2 * recall * precision) / (recall + precision) : 0;
  return {
    score: Math.min(99, Math.round(f1 * 100)),
    exact: false,
  };
}

export interface QuizQuestion {
  item: StudyItem;
  prompt: string;
  reading?: string;
  correctAnswer: string;
  options: string[];
}

export function buildQuizQuestion(item: StudyItem, pool: StudyItem[]): QuizQuestion {
  const candidates = pool.filter(
    (p) => p.id !== item.id && p.meaning.trim() && p.meaning.trim() !== item.meaning.trim()
  );
  const sameLang = candidates.filter((p) => p.sourceLang === item.sourceLang);
  const orderedPool = sameLang.length >= 3 ? sameLang : candidates;
  const distractors = Array.from(new Set(orderedPool.map((p) => p.meaning.trim())));
  const picked = shuffleArray(distractors).slice(0, 3);

  return {
    item,
    prompt: item.front,
    reading: item.reading,
    correctAnswer: item.meaning.trim(),
    options: shuffleArray([item.meaning.trim(), ...picked]),
  };
}

function escapeTsvField(val: string | undefined): string {
  return String(val || '')
    .replace(/\t/g, ' ')
    .replace(/\r?\n/g, '<br>')
    .trim();
}

export function exportStudyItemsToAnkiTsv(items: StudyItem[]): string {
  return items
    .map((it) => {
      const tags = `kaiwatube ${it.sourceLang} ${it.itemType}`;
      return [
        escapeTsvField(it.front),
        escapeTsvField(it.reading),
        escapeTsvField(it.meaning),
        escapeTsvField(it.contextSentence),
        escapeTsvField(it.note),
        tags,
      ].join('\t');
    })
    .join('\n');
}
