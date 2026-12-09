import { describe, expect, it } from 'bun:test';
import {
  parseJson3TimedWords,
  parseSrv3XmlTimedWords,
  resegmentTimedWords,
} from '../server/subtitleResegmenter';
import {
  alignVerbatimSentences,
  buildPauseAnnotatedTranscript,
} from '../src/services/subtitleMerger';
import type { SubtitleCue } from '../src/types';

describe('Tier 1: json3 & srv3 word-level parsing + resegmentation', () => {
  it('parses json3 word offsets and recovers acoustic pauses between Doraemon speaker turns', () => {
    const json3 = {
      events: [
        {
          tStartMs: 45000,
          dDurationMs: 5000,
          segs: [
            { utf8: 'ないよ', tOffsetMs: 0 },
            { utf8: 'じゃ', tOffsetMs: 1100 },
            { utf8: '行ってきます', tOffsetMs: 1500 },
            { utf8: 'お行儀よくね', tOffsetMs: 2800 },
            { utf8: 'しか', tOffsetMs: 4400 },
          ],
        },
        {
          tStartMs: 49600,
          dDurationMs: 3600,
          segs: [
            { utf8: 'ちゃんに迷惑かけちゃだめよ', tOffsetMs: 0 },
            { utf8: '分かってる', tOffsetMs: 2400 },
          ],
        },
      ],
    };

    const parsed = parseJson3TimedWords(json3, 'ja');
    expect(parsed.hasWordTimings).toBe(true);
    expect(parsed.words.length).toBe(7);

    const cues = resegmentTimedWords(parsed.words, 'ja');
    const texts = cues.map((c) => c.text);
    expect(texts).toEqual([
      'ないよ',
      'じゃ行ってきます',
      'お行儀よくね',
      'しかちゃんに迷惑かけちゃだめよ',
      '分かってる',
    ]);
  });

  it('parses srv3 XML <s t="..."> word offsets cleanly', () => {
    const srv3 = `<timedtext format="3"><body>
      <p t="1000" d="4000"><s t="0">おはようございます</s><s t="2200">元気ですか</s></p>
    </body></timedtext>`;
    const parsed = parseSrv3XmlTimedWords(srv3, 'ja');
    expect(parsed.hasWordTimings).toBe(true);
    const cues = resegmentTimedWords(parsed.words, 'ja');
    expect(cues.map((c) => c.text)).toEqual(['おはようございます', '元気ですか']);
  });
});

describe('Tier 2: Verbatim AI split+merge & character-timeline alignment', () => {
  it('splits a single glued cue and merges broken words across cues with exact monotonic timestamps', () => {
    const rawCues: SubtitleCue[] = [
      { id: '1', start: 45.0, end: 49.0, ja: 'ないよ じゃ行ってきます お行儀よくね しか' },
      { id: '2', start: 49.05, end: 53.0, ja: 'ちゃんに迷惑かけちゃだめよ 分かってる' },
    ];

    const aiSentences = [
      { text: 'ないよ。' },
      { text: 'じゃ、行ってきます！' },
      { text: 'お行儀よくね。' },
      { text: 'しかちゃんに迷惑かけちゃだめよ。' },
      { text: '分かってる！' },
    ];

    const res = alignVerbatimSentences(aiSentences, rawCues, 0, 1, 'ja');
    expect(res.ok).toBe(true);
    expect(res.coverage).toBe(1);
    expect(res.aligned.length).toBe(5);
    expect(res.aligned[3].startCueIndex).toBe(0);
    expect(res.aligned[3].endCueIndex).toBe(1);

    for (let i = 1; i < res.aligned.length; i++) {
      expect(res.aligned[i].start).toBeGreaterThanOrEqual(res.aligned[i - 1].end);
      expect(res.aligned[i].end).toBeGreaterThan(res.aligned[i].start);
    }
  });

  it('rejects hallucinated or truncated AI output when character coverage < 85%', () => {
    const rawCues: SubtitleCue[] = [
      { id: '1', start: 1.0, end: 4.0, ja: '今日はとてもいい天気ですね。散歩に行きましょう。' },
    ];
    const res = alignVerbatimSentences([{ text: '今日は' }], rawCues, 0, 0, 'ja');
    expect(res.ok).toBe(false);
    expect(res.coverage).toBeLessThan(0.85);
  });

  it('annotates word-level silence gaps with [PAUSE X.Xs] in transcript stream', () => {
    const rawCues: SubtitleCue[] = [
      {
        id: '1',
        start: 10,
        end: 13,
        ja: '大丈夫 ありがとう',
        words: [
          { text: '大丈夫', start: 10.0, end: 10.6 },
          { text: 'ありがとう', start: 11.5, end: 12.2 },
        ],
      },
    ];
    const stream = buildPauseAnnotatedTranscript(rawCues, 0, 0, 'ja', (s) => s);
    expect(stream).toContain('[PAUSE 0.9s]');
  });

  it('splits medium-pause JA turn starters and weak だ endings into standalone cues', () => {
    const words = [
      { text: 'ちょっと', start: 66.4, end: 66.92 },
      { text: '勉強', start: 66.92, end: 67.44 },
      { text: 'に', start: 67.44, end: 67.6 },
      { text: 'ほお', start: 68.12, end: 68.84 },
      { text: 'そりゃ', start: 68.84, end: 69.28 },
      { text: 'いい', start: 69.28, end: 69.48 },
      { text: 'こと', start: 69.48, end: 69.68 },
      { text: 'だ', start: 69.68, end: 69.84 },
      { text: 'だったら', start: 70.44, end: 71.0 },
      { text: 'いい', start: 71.0, end: 71.24 },
      { text: '勉強', start: 71.24, end: 71.64 },
      { text: '部屋', start: 71.64, end: 71.92 },
      { text: 'を', start: 71.92, end: 72.08 },
      { text: '貸し', start: 72.08, end: 72.36 },
      { text: 'て', start: 72.36, end: 72.6 },
      { text: 'やろう', start: 73.04, end: 73.64 },
    ];
    const cues = resegmentTimedWords(words, 'ja');
    expect(cues.map((c) => c.text)).toEqual([
      'ちょっと勉強に',
      'ほおそりゃいいことだ',
      'だったらいい勉強部屋を貸してやろう',
    ]);
  });

  it('merges orphan trailing particles backward or forward instead of leaving 1-char cues', () => {
    const words = [
      { text: '分かっ', start: 51.8, end: 52.16 },
      { text: 'てる', start: 52.16, end: 52.46 },
      { text: 'よ', start: 53.4, end: 53.56 },
      { text: 'そう', start: 54.4, end: 54.64 },
      { text: 'いう', start: 54.64, end: 54.96 },
      { text: 'こと', start: 54.96, end: 55.4 },
      { text: 'か', start: 55.4, end: 55.6 },
      { text: '嫌', start: 61.12, end: 61.36 },
      { text: 'な', start: 61.36, end: 61.64 },
      { text: '予感', start: 61.64, end: 61.94 },
      { text: 'よ', start: 62.64, end: 62.8 },
      { text: '伸び', start: 63.16, end: 63.52 },
      { text: 'た', start: 63.52, end: 63.84 },
      { text: 'どこ', start: 63.84, end: 64.2 },
      { text: '行く', start: 64.2, end: 64.5 },
      { text: 'ん', start: 64.5, end: 64.65 },
      { text: 'だ', start: 64.65, end: 64.85 },
      { text: 'いい', start: 80.36, end: 80.66 },
      { text: 'よ', start: 82.68, end: 82.84 },
    ];
    const cues = resegmentTimedWords(words, 'ja');
    expect(cues.map((c) => c.text)).toEqual([
      '分かってるよ',
      'そういうことか',
      '嫌な予感',
      'よ伸びたどこ行くんだ',
      'いいよ',
    ]);
  });
});
