import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { extractVideoIdFromUrl } from '../adapters/youtubeAdapter';
import { analyzeSentenceWithGemini, mergeSubtitlesWithGemini } from '../services/geminiClient';
import { loadExtensionSettings, saveExtensionSettings, subscribeSettingsChanges } from '../services/settingsStorage';
import { loadSubtitleSourcesForVideo } from '../services/subtitlePipeline';
import { findActiveSubtitleCue, parseSrtOrVtt } from '../services/subtitleTiming';
import {
  DEFAULT_EXTENSION_SETTINGS,
  ExtensionSettings,
  JapaneseAnalysisResult,
  resolveTargetLang,
  SubtitleCue,
  SubtitleSourceOption,
} from '../types';
import {
  detectLanguageFromText,
  type LearnLang,
  type SourceLangPreference,
} from '../i18n/languages';
import { NetflixSubtitleOverlay } from './NetflixSubtitleOverlay';
import { RightStudyPanel } from './RightStudyPanel';

const OVERLAY_HOST_ID = 'kaiwatube-watch-overlay-host';
const PANEL_HOST_ID = 'kaiwatube-watch-panel-host';

function createShadowMount(hostId: string): { host: HTMLElement; mountEl: HTMLElement } {
  const host = document.createElement('div');
  host.id = hostId;
  const shadow = host.attachShadow({ mode: 'open' });

  const cssLink = document.createElement('link');
  cssLink.rel = 'stylesheet';
  cssLink.href = chrome.runtime.getURL('content.css');
  shadow.appendChild(cssLink);

  const mountEl = document.createElement('div');
  shadow.appendChild(mountEl);
  return { host, mountEl };
}

const KaiwaTubeWatchRuntime: React.FC = () => {
  const [videoId, setVideoId] = useState<string | null>(() => extractVideoIdFromUrl(window.location.href));
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_EXTENSION_SETTINGS);
  const [sources, setSources] = useState<SubtitleSourceOption[]>([]);
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [activeCue, setActiveCue] = useState<SubtitleCue | null>(null);
  const [detectedSourceLang, setDetectedSourceLang] = useState<LearnLang>('ja');
  const [loadingSubtitles, setLoadingSubtitles] = useState(false);

  const effectiveSourceLang: LearnLang =
    settings.sourceLangPreference === 'auto' ? detectedSourceLang : settings.sourceLangPreference;
  const effectiveTargetLang = resolveTargetLang(settings);
  const effectiveSourceLangRef = useRef<LearnLang>(effectiveSourceLang);
  effectiveSourceLangRef.current = effectiveSourceLang;

  const [loopCue, setLoopCue] = useState(false);
  const [activeTab, setActiveTab] = useState<'transcript' | 'analysis'>('transcript');
  const [aiMergingStatus, setAiMergingStatus] = useState<string | null>(null);
  const [analysisTargetCue, setAnalysisTargetCue] = useState<SubtitleCue | null>(null);
  const [analysisResult, setAnalysisResult] = useState<JapaneseAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const overlayRootRef = useRef<Root | null>(null);
  const panelRootRef = useRef<Root | null>(null);
  const wasPlayingBeforeHoverRef = useRef(false);
  const lastPausedCueIdRef = useRef<string | null>(null);

  const cuesRef = useRef(cues);
  cuesRef.current = cues;
  const activeCueRef = useRef(activeCue);
  activeCueRef.current = activeCue;
  const loopCueRef = useRef(loopCue);
  loopCueRef.current = loopCue;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const getVideoElement = useCallback((): HTMLVideoElement | null => {
    return document.querySelector('#movie_player video') || document.querySelector('video.html5-main-video');
  }, []);

  // Load & subscribe settings
  useEffect(() => {
    void loadExtensionSettings().then(setSettings);
    return subscribeSettingsChanges(setSettings);
  }, []);

  // Watch YouTube SPA route changes
  useEffect(() => {
    const syncUrl = () => {
      const nextId = extractVideoIdFromUrl(window.location.href);
      setVideoId((prev) => (prev !== nextId ? nextId : prev));
    };

    window.addEventListener('yt-navigate-finish', syncUrl);
    window.addEventListener('popstate', syncUrl);
    const timer = window.setInterval(syncUrl, 1200);

    return () => {
      window.removeEventListener('yt-navigate-finish', syncUrl);
      window.removeEventListener('popstate', syncUrl);
      window.clearInterval(timer);
    };
  }, []);

  // Fetch subtitles whenever videoId changes
  useEffect(() => {
    if (!videoId) {
      setSources([]);
      setActiveSourceId(null);
      setCues([]);
      setActiveCue(null);
      return;
    }

    let cancelled = false;
    setLoadingSubtitles(true);
    setSources([]);
    setCues([]);
    setActiveCue(null);
    setAnalysisResult(null);
    setAnalysisError(null);
    lastPausedCueIdRef.current = null;

    void loadSubtitleSourcesForVideo(
      videoId,
      settingsRef.current.apiBaseUrl,
      settings.sourceLangPreference,
      effectiveTargetLang
    )
      .then((res) => {
        if (cancelled) return;
        setSources(res.sources);
        setActiveSourceId(res.activeSourceId);
        setDetectedSourceLang(res.detectedLang);
        const first = res.sources.find((s) => s.id === res.activeSourceId) || res.sources[0];
        setCues(first?.cues || []);
      })
      .finally(() => {
        if (!cancelled) setLoadingSubtitles(false);
      });

    return () => {
      cancelled = true;
    };
  }, [videoId, settings.sourceLangPreference, effectiveTargetLang]);

  // Mount Shadow DOM containers into YouTube DOM when watching a video
  useEffect(() => {
    if (!videoId) return;

    const ensureMounted = () => {
      const player = document.getElementById('movie_player');
      if (player && !document.getElementById(OVERLAY_HOST_ID)) {
        const { host, mountEl } = createShadowMount(OVERLAY_HOST_ID);
        host.style.position = 'absolute';
        host.style.left = '0';
        host.style.right = '0';
        host.style.bottom = '68px';
        host.style.zIndex = '2147483647';
        host.style.pointerEvents = 'none';
        player.appendChild(host);
        overlayRootRef.current = createRoot(mountEl);
      }

      const secondary =
        document.querySelector('#secondary-inner') || document.querySelector('#secondary');
      if (secondary && !document.getElementById(PANEL_HOST_ID)) {
        const { host, mountEl } = createShadowMount(PANEL_HOST_ID);
        host.style.display = 'block';
        host.style.width = '100%';
        secondary.prepend(host);
        panelRootRef.current = createRoot(mountEl);
      }
    };

    ensureMounted();
    const mountTimer = window.setInterval(ensureMounted, 1000);
    return () => {
      window.clearInterval(mountTimer);
    };
  }, [videoId]);

  // Video playback sync loop (active cue + loop + autoPauseEndOfCue)
  useEffect(() => {
    if (!videoId) return;
    let rafId = 0;

    const tick = () => {
      const video = getVideoElement();
      const list = cuesRef.current;
      if (video && list.length > 0) {
        const t = video.currentTime;
        const currentActive = activeCueRef.current;

        if (loopCueRef.current && currentActive && !video.paused && t >= currentActive.end - 0.04) {
          video.currentTime = currentActive.start;
        } else if (
          settingsRef.current.autoPauseEndOfCue &&
          currentActive &&
          !video.paused &&
          t >= currentActive.end - 0.04 &&
          lastPausedCueIdRef.current !== currentActive.id
        ) {
          lastPausedCueIdRef.current = currentActive.id;
          video.pause();
        }

        const matched = findActiveSubtitleCue(list, t);
        if (matched?.id !== currentActive?.id) {
          setActiveCue(matched);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [videoId, getVideoElement]);

  const seekToCue = useCallback(
    (cue: SubtitleCue) => {
      const video = getVideoElement();
      if (!video) return;
      lastPausedCueIdRef.current = null;
      video.currentTime = cue.start;
      setActiveCue(cue);
      if (video.paused) void video.play().catch(() => {});
    },
    [getVideoElement]
  );

  const stepCue = useCallback(
    (delta: -1 | 1) => {
      const list = cuesRef.current;
      if (!list.length) return;
      const video = getVideoElement();
      const t = video?.currentTime || 0;
      const curIdx = activeCueRef.current
        ? list.findIndex((c) => c.id === activeCueRef.current?.id)
        : list.findIndex((c) => c.start >= t);
      const baseIdx = curIdx === -1 ? (delta > 0 ? -1 : list.length) : curIdx;
      const nextIdx = Math.max(0, Math.min(list.length - 1, baseIdx + delta));
      seekToCue(list[nextIdx]);
    },
    [getVideoElement, seekToCue]
  );

  const handleToggleSetting = useCallback(
    (key: 'showFurigana' | 'showVietnamese' | 'autoPauseEndOfCue') => {
      const nextVal = !settingsRef.current[key];
      void saveExtensionSettings({ [key]: nextVal }).then(setSettings);
    },
    []
  );

  const handleCycleFontSize = useCallback(() => {
    const order: Array<'sm' | 'md' | 'lg'> = ['sm', 'md', 'lg'];
    const curIdx = order.indexOf(settingsRef.current.fontSize);
    const nextSize = order[(curIdx + 1) % order.length];
    void saveExtensionSettings({ fontSize: nextSize }).then(setSettings);
  }, []);

  const handleUpdateCue = useCallback((id: string, patch: { ja?: string; vi?: string }) => {
    setCues((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }, []);

  const handleMergeNextCue = useCallback((id: string) => {
    setCues((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      if (idx === -1 || idx >= prev.length - 1) return prev;
      const cur = prev[idx];
      const next = prev[idx + 1];
      const merged: SubtitleCue = {
        ...cur,
        end: Math.max(cur.end, next.end),
        ja: `${cur.ja}${next.ja}`,
        vi: [cur.vi, next.vi].filter(Boolean).join(' '),
      };
      return [...prev.slice(0, idx), merged, ...prev.slice(idx + 2)];
    });
  }, []);

  const handleDeleteCue = useCallback((id: string) => {
    setCues((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const handleAnalyzeCue = useCallback(async (cue: SubtitleCue) => {
    setActiveTab('analysis');
    setAnalysisTargetCue(cue);
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await analyzeSentenceWithGemini(
        settingsRef.current.geminiApiKey,
        cue.ja,
        settingsRef.current.geminiModel,
        effectiveSourceLangRef.current,
        resolveTargetLang(settingsRef.current)
      );
      setAnalysisResult(result);
    } catch (err: any) {
      setAnalysisError(err?.message || 'Không thể phân tích câu bằng Gemini AI.');
    } finally {
      setAnalyzing(false);
    }
  }, []);

  const handleUploadSubtitleFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseSrtOrVtt(text);
      if (!parsed.length) return;
      const sample = parsed.slice(0, 20).map((c) => c.ja).join(' ');
      setDetectedSourceLang(detectLanguageFromText(sample));
      const id = `uploaded_${Date.now()}`;
      const newSrc: SubtitleSourceOption = {
        id,
        label: `📄 ${file.name} (${parsed.length} câu)`,
        kind: 'uploaded',
        cues: parsed,
      };
      setSources((prev) => [newSrc, ...prev]);
      setActiveSourceId(id);
      setCues(parsed);
    };
    reader.readAsText(file, 'utf-8');
  }, []);

  const handleAiMergeSubtitles = useCallback(async () => {
    if (!cuesRef.current.length) return;
    setAiMergingStatus('Đang chuẩn bị AI Gộp câu...');
    try {
      const merged = await mergeSubtitlesWithGemini(
        settingsRef.current.geminiApiKey,
        cuesRef.current,
        settingsRef.current.geminiModel,
        setAiMergingStatus,
        effectiveSourceLangRef.current,
        resolveTargetLang(settingsRef.current),
        settingsRef.current.aiContextTranslate
      );
      const id = `ai_${Date.now()}`;
      const newSrc: SubtitleSourceOption = {
        id,
        label: `✨ AI Đã gộp câu (${merged.length} câu)`,
        kind: 'ai_merged',
        cues: merged,
      };
      setSources((prev) => [newSrc, ...prev]);
      setActiveSourceId(id);
      setCues(merged);
    } catch (err: any) {
      setActiveTab('analysis');
      setAnalysisError(err?.message || 'Không thể gộp câu bằng Gemini AI.');
    } finally {
      setAiMergingStatus(null);
    }
  }, []);

  // Listening shortcuts: A (prev), S (loop), D (next), Q (auto-pause), F (furigana), V (vi)
  useEffect(() => {
    if (!videoId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'a') {
        e.preventDefault();
        stepCue(-1);
      } else if (key === 'd') {
        e.preventDefault();
        stepCue(1);
      } else if (key === 's') {
        e.preventDefault();
        setLoopCue((v) => !v);
      } else if (key === 'q') {
        e.preventDefault();
        handleToggleSetting('autoPauseEndOfCue');
      } else if (key === 'f') {
        e.preventDefault();
        handleToggleSetting('showFurigana');
      } else if (key === 'v') {
        e.preventDefault();
        handleToggleSetting('showVietnamese');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videoId, stepCue, handleToggleSetting]);

  // Render into Shadow DOM roots
  useEffect(() => {
    if (overlayRootRef.current) {
      overlayRootRef.current.render(
        <NetflixSubtitleOverlay
          cue={activeCue}
          sourceLang={effectiveSourceLang}
          settings={settings}
          loopCue={loopCue}
          onStepCue={stepCue}
          onToggleLoop={() => setLoopCue((v) => !v)}
          onToggleSetting={handleToggleSetting}
          onCycleFontSize={handleCycleFontSize}
          onAnalyzeCue={handleAnalyzeCue}
          onPauseVideoForLookup={() => {
            const video = getVideoElement();
            if (video && !video.paused) {
              wasPlayingBeforeHoverRef.current = true;
              video.pause();
            } else {
              wasPlayingBeforeHoverRef.current = false;
            }
          }}
          onResumeVideoAfterLookup={() => {
            const video = getVideoElement();
            if (video && wasPlayingBeforeHoverRef.current && video.paused) {
              wasPlayingBeforeHoverRef.current = false;
              void video.play().catch(() => {});
            }
          }}
        />
      );
    }

    if (panelRootRef.current) {
      panelRootRef.current.render(
        <RightStudyPanel
          sources={sources}
          activeSourceId={activeSourceId}
          cues={cues}
          activeCue={activeCue}
          sourceLang={effectiveSourceLang}
          onChangeSourceLangPref={(pref: SourceLangPreference) => {
            setSettings((prev) => ({ ...prev, sourceLangPreference: pref }));
            void saveExtensionSettings({ sourceLangPreference: pref });
          }}
          loadingSubtitles={loadingSubtitles}
          settings={settings}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          onSelectSource={(id) => {
            setActiveSourceId(id);
            const found = sources.find((s) => s.id === id);
            if (found) setCues(found.cues);
          }}
          onSeekToCue={seekToCue}
          onUploadSubtitleFile={handleUploadSubtitleFile}
          onAiMergeSubtitles={handleAiMergeSubtitles}
          aiMergingStatus={aiMergingStatus}
          analysisTargetCue={analysisTargetCue}
          analysisResult={analysisResult}
          analyzing={analyzing}
          analysisError={analysisError}
          onAnalyzeCue={handleAnalyzeCue}
          onUpdateCue={handleUpdateCue}
          onMergeNextCue={handleMergeNextCue}
          onDeleteCue={handleDeleteCue}
          onPauseVideoForLookup={() => {
            const video = getVideoElement();
            if (video && !video.paused) {
              wasPlayingBeforeHoverRef.current = true;
              video.pause();
            } else {
              wasPlayingBeforeHoverRef.current = false;
            }
          }}
          onResumeVideoAfterLookup={() => {
            const video = getVideoElement();
            if (video && wasPlayingBeforeHoverRef.current && video.paused) {
              wasPlayingBeforeHoverRef.current = false;
              void video.play().catch(() => {});
            }
          }}
        />
      );
    }
  }, [
    activeCue,
    effectiveSourceLang,
    settings,
    loopCue,
    sources,
    activeSourceId,
    cues,
    loadingSubtitles,
    activeTab,
    aiMergingStatus,
    analysisTargetCue,
    analysisResult,
    analyzing,
    analysisError,
    stepCue,
    handleToggleSetting,
    handleAnalyzeCue,
    getVideoElement,
    seekToCue,
    handleUploadSubtitleFile,
    handleAiMergeSubtitles,
  ]);

  return null;
};

if (!document.getElementById('kaiwatube-watch-runtime-root')) {
  const runtimeEl = document.createElement('div');
  runtimeEl.id = 'kaiwatube-watch-runtime-root';
  runtimeEl.style.display = 'none';
  document.documentElement.appendChild(runtimeEl);
  createRoot(runtimeEl).render(<KaiwaTubeWatchRuntime />);
}
