import type { LearnLang } from '../i18n/languages';

const BCP47_MAP: Record<LearnLang, string> = {
  ja: 'ja-JP',
  en: 'en-US',
  ko: 'ko-KR',
  zh: 'zh-CN',
};

function getSpeechRecognitionCtor(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor());
}

export function startSpeechCapture(
  lang: LearnLang,
  callbacks: {
    onInterim?: (text: string) => void;
    onFinal: (text: string) => void;
    onError?: (message: string) => void;
    onEnd?: () => void;
  }
): () => void {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('Trình duyệt hiện tại không hỗ trợ nhận diện giọng nói (SpeechRecognition).');
    callbacks.onEnd?.();
    return () => {};
  }

  const rec = new Ctor();
  rec.lang = BCP47_MAP[lang] || 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let finalText = '';

  rec.onresult = (event: any) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const chunk = String(event.results[i][0]?.transcript || '');
      if (event.results[i].isFinal) {
        finalText += chunk;
      } else {
        interim += chunk;
      }
    }
    if (interim) callbacks.onInterim?.(finalText + interim);
    if (finalText) callbacks.onFinal(finalText.trim());
  };

  rec.onerror = (event: any) => {
    const code = String(event?.error || 'unknown');
    if (code === 'not-allowed') {
      callbacks.onError?.('Chưa cấp quyền Micro cho trang web.');
    } else if (code !== 'aborted') {
      callbacks.onError?.(`Lỗi nhận diện giọng nói (${code}).`);
    }
  };

  rec.onend = () => {
    callbacks.onEnd?.();
  };

  try {
    rec.start();
  } catch {
    callbacks.onError?.('Không thể khởi động Micro.');
    callbacks.onEnd?.();
  }

  return () => {
    try {
      rec.stop();
    } catch {}
  };
}
