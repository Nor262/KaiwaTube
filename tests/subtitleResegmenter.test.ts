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

  it('reattaches json3 1000ms-offset carryover words to the right sentence without time desync', () => {
    const json3 = {
      events: [
        {
          tStartMs: 113000,
          dDurationMs: 3560,
          segs: [
            { utf8: 'どこ', tOffsetMs: 0 },
            { utf8: 'で', tOffsetMs: 280 },
            { utf8: '道', tOffsetMs: 479 },
            { utf8: 'くくっ', tOffsetMs: 799 },
            { utf8: 'て', tOffsetMs: 1320 },
            { utf8: 'ん', tOffsetMs: 1439 },
          ],
        },
        {
          tStartMs: 117200,
          dDurationMs: 5760,
          segs: [
            { utf8: 'だろう', tOffsetMs: 0 },
            { utf8: 'のび太', tOffsetMs: 1000 },
            { utf8: 'さん', tOffsetMs: 1400 },
            { utf8: 'の', tOffsetMs: 1559 },
            { utf8: '声', tOffsetMs: 1680 },
            { utf8: 'だ', tOffsetMs: 1879 },
            { utf8: 'わ', tOffsetMs: 1959 },
            { utf8: 'なん', tOffsetMs: 2839 },
            { utf8: 'で', tOffsetMs: 2919 },
          ],
        },
        {
          tStartMs: 120200,
          dDurationMs: 2760,
          segs: [
            { utf8: 'ジャイアン', tOffsetMs: 0 },
            { utf8: 'の', tOffsetMs: 480 },
            { utf8: '家', tOffsetMs: 599 },
          ],
        },
        {
          tStartMs: 129679,
          dDurationMs: 6441,
          segs: [
            { utf8: 'に', tOffsetMs: 0 },
            { utf8: 'スバ', tOffsetMs: 1000 },
            { utf8: 'と', tOffsetMs: 1521 },
            { utf8: '掃除', tOffsetMs: 1640 },
            { utf8: '押し付け', tOffsetMs: 2041 },
            { utf8: 'られ', tOffsetMs: 2481 },
          ],
        },
        {
          tStartMs: 133400,
          dDurationMs: 5520,
          segs: [
            { utf8: 'た', tOffsetMs: 0 },
            { utf8: 'が', tOffsetMs: 1000 },
            { utf8: 'ママ', tOffsetMs: 1160 },
            { utf8: 'に', tOffsetMs: 1440 },
            { utf8: '言わ', tOffsetMs: 1559 },
            { utf8: 'れ', tOffsetMs: 1720 },
            { utf8: 'た', tOffsetMs: 1880 },
            { utf8: 'こと', tOffsetMs: 2000 },
            { utf8: 'を', tOffsetMs: 2119 },
            { utf8: '押し付け', tOffsetMs: 2479 },
            { utf8: 'た', tOffsetMs: 2900 },
            { utf8: 'よ', tOffsetMs: 3000 },
          ],
        },
        {
          tStartMs: 138920,
          dDurationMs: 4000,
          segs: [
            { utf8: 'え', tOffsetMs: 0 },
            { utf8: '仕方ない', tOffsetMs: 1000 },
            { utf8: 'わ', tOffsetMs: 1679 },
            { utf8: 'ね', tOffsetMs: 1880 },
          ],
        },
      ],
    };

    const parsed = parseJson3TimedWords(json3, 'ja');
    const cues = resegmentTimedWords(parsed.words, 'ja');
    expect(cues.map((c) => c.text)).toEqual([
      'どこで道くくってんだろう',
      'のび太さんの声だわ',
      'なんでジャイアンの家に',
      'スバと掃除押し付けられた',
      'がママに言われたことを押し付けたよ',
      'え仕方ないわね',
    ]);
    // Ensure 'どこで道くくってんだろう' stays anchored around 113s-115s, not stretched to 117.6s
    expect(cues[0].start).toBeCloseTo(113.0, 1);
    expect(cues[0].end).toBeLessThan(115.5);
    // Ensure 'なんでジャイアンの家に' stays around 120s-121.5s, not 129.68s
    expect(cues[2].start).toBeCloseTo(120.04, 1);
    expect(cues[2].end).toBeLessThan(122.0);
    // Ensure 'え仕方ないわね' starts near 139.5s rather than 138.92s
    expect(cues[5].start).toBeGreaterThanOrEqual(139.5);
  });

  it('keeps trailing conjunctive particles (から/けど) attached and separates 2-speaker turns on の/てる/でしょ/いい', () => {
    const json3 = {
      events: [
        {
          tStartMs: 30359,
          dDurationMs: 8040,
          segs: [
            { utf8: 'く', tOffsetMs: 0 },
            { utf8: 'ん', tOffsetMs: 481 },
            { utf8: 'お', tOffsetMs: 1000 },
            { utf8: 'めかし', tOffsetMs: 1201 },
            { utf8: 'し', tOffsetMs: 1720 },
            { utf8: 'て', tOffsetMs: 1801 },
            { utf8: 'どこ', tOffsetMs: 1880 },
            { utf8: '行く', tOffsetMs: 2240 },
            { utf8: 'の', tOffsetMs: 2521 },
            { utf8: '連れ', tOffsetMs: 3121 },
            { utf8: 'て', tOffsetMs: 3441 },
            { utf8: '行か', tOffsetMs: 3520 },
          ],
        },
        {
          tStartMs: 34120,
          dDurationMs: 5759,
          segs: [
            { utf8: 'ない', tOffsetMs: 0 },
            { utf8: 'よ', tOffsetMs: 200 },
            { utf8: '勉強', tOffsetMs: 759 },
            { utf8: 'し', tOffsetMs: 1279 },
            { utf8: 'に', tOffsetMs: 1400 },
            { utf8: '行く', tOffsetMs: 1480 },
            { utf8: 'ん', tOffsetMs: 1759 },
            { utf8: 'だ', tOffsetMs: 1840 },
            { utf8: 'から', tOffsetMs: 2360 },
            { utf8: '勉強', tOffsetMs: 3360 },
            { utf8: 'なら', tOffsetMs: 3840 },
            { utf8: 'うち', tOffsetMs: 4040 },
          ],
        },
        {
          tStartMs: 38399,
          dDurationMs: 5281,
          segs: [
            { utf8: 'で', tOffsetMs: 0 },
            { utf8: 'やれ', tOffsetMs: 121 },
            { utf8: 'ば', tOffsetMs: 320 },
            { utf8: 'いい', tOffsetMs: 561 },
            { utf8: 'の', tOffsetMs: 761 },
          ],
        },
        {
          tStartMs: 39879,
          dDurationMs: 2000,
          segs: [
            { utf8: 'に', tOffsetMs: 0 },
            { utf8: '掃除', tOffsetMs: 1000 },
            { utf8: 'し', tOffsetMs: 1360 },
            { utf8: 'てる', tOffsetMs: 1440 },
            { utf8: '意外', tOffsetMs: 2041 },
            { utf8: 'に', tOffsetMs: 2321 },
            { utf8: '綺麗', tOffsetMs: 2440 },
          ],
        },
        {
          tStartMs: 86479,
          dDurationMs: 5441,
          segs: [
            { utf8: '好き', tOffsetMs: 0 },
            { utf8: 'な', tOffsetMs: 201 },
            { utf8: 'よう', tOffsetMs: 361 },
            { utf8: 'に', tOffsetMs: 481 },
            { utf8: '使っ', tOffsetMs: 600 },
            { utf8: 'て', tOffsetMs: 921 },
            { utf8: 'いい', tOffsetMs: 1081 },
            { utf8: 'いいっ', tOffsetMs: 1921 },
            { utf8: 'て', tOffsetMs: 2441 },
            { utf8: 'ば', tOffsetMs: 2600 },
          ],
        },
        {
          tStartMs: 272639,
          dDurationMs: 7681,
          segs: [
            { utf8: 'うわ', tOffsetMs: 0 },
            { utf8: 'すっかり', tOffsetMs: 1000 },
            { utf8: '綺麗', tOffsetMs: 1560 },
            { utf8: 'に', tOffsetMs: 1881 },
            { utf8: 'なっ', tOffsetMs: 2000 },
            { utf8: 'た', tOffsetMs: 2161 },
            { utf8: 'でしょ', tOffsetMs: 2280 },
            { utf8: '2人', tOffsetMs: 3280 },
            { utf8: 'で', tOffsetMs: 3601 },
          ],
        },
        {
          tStartMs: 276360,
          dDurationMs: 2000,
          segs: [
            { utf8: '掃除', tOffsetMs: 0 },
            { utf8: 'し', tOffsetMs: 399 },
            { utf8: 'た', tOffsetMs: 480 },
            { utf8: 'の', tOffsetMs: 559 },
            { utf8: '違う', tOffsetMs: 1440 },
            { utf8: 'よ', tOffsetMs: 1839 },
          ],
        },
      ],
    };

    const parsed = parseJson3TimedWords(json3, 'ja');
    const cues = resegmentTimedWords(parsed.words, 'ja');
    expect(cues.map((c) => c.text)).toEqual([
      'くんおめかししてどこ行くの',
      '連れて行かないよ',
      '勉強しに行くんだから',
      '勉強ならうちでやればいいのに',
      '掃除してる',
      '意外に綺麗',
      '好きなように使っていい',
      'いいってば',
      'うわ',
      'すっかり綺麗になったでしょ',
      '2人で掃除したの',
      '違うよ',
    ]);
  });

  it('reattaches split compound nouns, isolates standalone greetings/interjections, and recovers sokuon stems across [音楽]', () => {
    const json3 = {
      events: [
        {
          tStartMs: 155840,
          dDurationMs: 3600,
          segs: [
            { utf8: 'もらおう', tOffsetMs: 0 },
            { utf8: 'ハウス', tOffsetMs: 1000 },
          ],
        },
        {
          tStartMs: 160239,
          dDurationMs: 4000,
          segs: [
            { utf8: 'ロボット', tOffsetMs: 0 },
            { utf8: 'これ', tOffsetMs: 1000 },
            { utf8: 'は', tOffsetMs: 1360 },
            { utf8: 'すごい', tOffsetMs: 1640 },
          ],
        },
        {
          tStartMs: 207560,
          dDurationMs: 4000,
          segs: [
            { utf8: 'よろしく', tOffsetMs: 0 },
            { utf8: 'え', tOffsetMs: 1000 },
          ],
        },
        {
          tStartMs: 218159,
          dDurationMs: 4000,
          segs: [
            { utf8: 'え', tOffsetMs: 0 },
            { utf8: 'ロボット', tOffsetMs: 1000 },
            { utf8: 'だ', tOffsetMs: 1521 },
            { utf8: 'から', tOffsetMs: 1640 },
          ],
        },
        {
          tStartMs: 283440,
          dDurationMs: 5000,
          segs: [
            { utf8: 'いらっしゃい', tOffsetMs: 0 },
            { utf8: 'たけし', tOffsetMs: 1000 },
            { utf8: 'が', tOffsetMs: 1360 },
            { utf8: 'いつ', tOffsetMs: 1520 },
            { utf8: 'も', tOffsetMs: 1680 },
            { utf8: 'お世話', tOffsetMs: 1920 },
            { utf8: 'に', tOffsetMs: 2280 },
            { utf8: 'なっ', tOffsetMs: 2440 },
            { utf8: 'て', tOffsetMs: 2640 },
            { utf8: 'ます', tOffsetMs: 2760 },
          ],
        },
        {
          tStartMs: 288240,
          dDurationMs: 3000,
          segs: [
            { utf8: '僕', tOffsetMs: 0 },
            { utf8: 'たち', tOffsetMs: 240 },
            { utf8: '勉強', tOffsetMs: 600 },
            { utf8: 'が', tOffsetMs: 1080 },
            { utf8: 'し', tOffsetMs: 1280 },
            { utf8: 'たい', tOffsetMs: 1360 },
            { utf8: 'ん', tOffsetMs: 1520 },
          ],
        },
        {
          tStartMs: 290919,
          dDurationMs: 3161,
          segs: [
            { utf8: 'だ', tOffsetMs: 0 },
            { utf8: 'けど', tOffsetMs: 81 },
            { utf8: '分かっ', tOffsetMs: 840 },
          ],
        },
        {
          tStartMs: 294100,
          dDurationMs: 3000,
          segs: [{ utf8: '[音楽]' }],
        },
        {
          tStartMs: 297479,
          dDurationMs: 3000,
          segs: [
            { utf8: 'た', tOffsetMs: 0 },
            { utf8: 'う', tOffsetMs: 1000 },
            { utf8: 'あ', tOffsetMs: 1600 },
          ],
        },
      ],
    };

    const parsed = parseJson3TimedWords(json3, 'ja');
    const cues = resegmentTimedWords(parsed.words, 'ja');
    expect(cues.map((c) => c.text)).toEqual([
      'もらおう',
      'ハウスロボット',
      'これはすごい',
      'よろしく',
      'え',
      'え',
      'ロボットだから',
      'いらっしゃい',
      'たけしがいつもお世話になってます',
      '僕たち勉強がしたいんだけど',
      '分かった',
      '[音楽]',
      'うあ',
    ]);
  });

  it('never emits orphan punctuation cues and splits multi-sentence CJK flat cues while preserving quotes', () => {
    const json3 = {
      events: [
        {
          tStartMs: 25800,
          dDurationMs: 4000,
          segs: [
            { utf8: '動画', tOffsetMs: 0 },
            { utf8: 'を', tOffsetMs: 400 },
            { utf8: '作る', tOffsetMs: 600 },
            { utf8: 'の', tOffsetMs: 900 },
            { utf8: 'は', tOffsetMs: 1050 },
            { utf8: '約1ヶ月', tOffsetMs: 1300 },
            { utf8: 'ぶり', tOffsetMs: 2200 },
            { utf8: 'です', tOffsetMs: 2600 },
            { utf8: '。', tOffsetMs: 2950 },
          ],
        },
        {
          tStartMs: 35000,
          dDurationMs: 4500,
          segs: [{ utf8: 'おはようございます。元気ですか？「はい！」と言った。' }],
        },
      ],
    };

    const parsed = parseJson3TimedWords(json3, 'ja');
    const cues = resegmentTimedWords(parsed.words, 'ja');
    expect(cues.map((c) => c.text)).toEqual([
      '動画を作るのは約1ヶ月ぶりです。',
      'おはようございます。',
      '元気ですか？',
      '「はい！」と言った。',
    ]);
  });
});
