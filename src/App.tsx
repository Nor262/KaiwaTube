import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Upload,
  BookOpen,
  ListVideo,
  MessageSquareText,
  Settings,
  Home,
  Loader2,
  AlertCircle,
  PanelLeftClose,
  PanelLeft,
  Search,
  Heart,
  UserCheck,
  Shield,
  X,
  Menu,
  Moon,
  Sun,
  GraduationCap,
  Bookmark,
  BookmarkCheck,
} from 'lucide-react';
import {
  ActiveSubtitleSourceKind,
  FavoriteItem,
  FavoriteItemType,
  ReviewRating,
  JapaneseAnalysisResult,
  PlaylistItem,
  SavedSubtitleTrack,
  StudyItem,
  SubtitleCue,
  User,
  YouTubeSearchPlaylist,
  YouTubeSearchVideo,
} from './types';
import {
  MAX_SUBTITLE_UPLOAD_BYTES,
  fetchAkaiwaSeriesData,
  fetchSubtitlesForVideo,
  fetchVideoMetadata,
  fetchYouTubePlaylistData,
  findRestoreCueForTime,
  isSafeClientHttpUrl,
  isValidAkaiwaSlug,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
  normalizeCueTimings,
  parseAkaiwaUrl,
  parseSrtOrVtt,
  parseYouTubeUrl,
} from './services/youtube';
import {
  analyzeJapaneseWithGemini,
  mergeSubtitlesWithGemini,
  quickTranslateJaToVi,
} from './services/gemini';
import {
  deleteCommunitySubtitle,
  deleteFavorite,
  deletePersonalSubtitle,
  fetchCurrentUser,
  fetchFavorites,
  fetchVideoSubtitles,
  publishCommunitySubtitle,
  reportCommunitySubtitle,
  saveFavorite,
  savePersonalSubtitle,
  setAuthToken,
  logoutAccount,
  translateBatchServer,
  updateCommunitySubtitle,
} from './services/api';
import {
  AppUrlState,
  parseAppUrl,
  pushAppUrl,
  replaceAppUrl,
} from './utils/urlState';
import { InteractiveJapaneseText, SaveStudyDraft } from './components/InteractiveJapaneseText';
import { TranscriptCueCard } from './components/TranscriptCueCard';
import { AuthModal } from './components/AuthModal';
import { AdminPanelModal } from './components/AdminPanelModal';
import { HomeFeedView, RecentWatchItem } from './components/HomeFeedView';
import { YouTubeSearchView } from './components/YouTubeSearchView';
import { FavoritesView } from './components/FavoritesView';
import { StudyHubView } from './components/StudyHubView';
import { SubtitleControlBar } from './components/SubtitleControlBar';
import { AnalysisTabPanel } from './components/AnalysisTabPanel';
import { SettingsModal } from './components/SettingsModal';
import { CustomSelect } from './components/CustomSelect';
import { computeStudyStats, scheduleFsrsReview } from './services/srsEngine';
import { buildStudyItemKey } from './services/studyExerciseEngine';
import {
  createDraftStudyItem,
  deleteStudyItemApi,
  fetchStudyDataApi,
  loadLocalStudyData,
  recordStudyReviewApi,
  saveLocalStudyData,
  syncGuestStudyItemsApi,
  upsertStudyItemApi,
} from './services/studyStore';
import {
  DEFAULT_GEMINI_MODEL,
  resolveActiveGeminiModel,
} from './services/subtitleMerger';
import { KaiwaLogo } from './components/KaiwaLogo';
import {
  THEME_STORAGE_KEY,
  ThemePreference,
  getNextManualTheme,
  parseThemePreference,
  resolveEffectiveTheme,
} from './utils/theme';
import { useI18n } from './i18n/I18nContext';
import {
  LEARN_LANGUAGES,
  UI_LANG_OPTIONS,
  detectLanguageFromText,
  type LearnLang,
  type SourceLangPreference,
  type UiLang,
} from './i18n/languages';

const RECENT_STORAGE_KEY = 'nihongo_recent_watch';

function loadRecentFromStorage(): RecentWatchItem[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item: any) =>
          item &&
          typeof item === 'object' &&
          isValidYouTubeVideoId(item.videoId) &&
          (!item.listId || isValidYouTubePlaylistId(item.listId)) &&
          (!item.slug || isValidAkaiwaSlug(item.slug))
      )
      .map((item: any) => ({
        ...item,
        thumbnail:
          isSafeClientHttpUrl(item.thumbnail) ||
          `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`,
      }))
      .slice(0, 12);
  } catch {
    return [];
  }
}

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: () => void;
  }
}

function formatPlaybackClock(secFloat: number): string {
  const safe = Math.max(0, Math.floor(Number(secFloat) || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function App() {
  // Theme: follows OS prefers-color-scheme by default, local toggle overrides in localStorage
  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    try {
      return parseThemePreference(localStorage.getItem(THEME_STORAGE_KEY));
    } catch {
      return 'system';
    }
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });
  const theme = resolveEffectiveTheme(themePref, systemPrefersDark);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Navigation & Route Mode
  const [appMode, setAppMode] = useState<
    'home' | 'watch' | 'search' | 'favorites' | 'study' | 'not_found'
  >('home');

  // Study Hub state (guest localStorage + server sync)
  const [studyItems, setStudyItems] = useState<StudyItem[]>(() => loadLocalStudyData().items);
  const [studyReviewDates, setStudyReviewDates] = useState<string[]>(
    () => loadLocalStudyData().reviewDates
  );
  const studyStats = useMemo(
    () => computeStudyStats(studyItems, studyReviewDates),
    [studyItems, studyReviewDates]
  );
  const savedStudyKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const item of studyItems) {
      keys.add(item.itemKey || buildStudyItemKey(item.itemType, item.sourceLang, item.front));
    }
    return keys;
  }, [studyItems]);

  useEffect(() => {
    saveLocalStudyData(studyItems, studyReviewDates);
  }, [studyItems, studyReviewDates]);
  const [searchQuery, setSearchQuery] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [recentItems, setRecentItems] = useState<RecentWatchItem[]>(loadRecentFromStorage);

  // Media Player Source State
  const [sourceKind, setSourceKind] = useState<'anime' | 'yt_playlist' | 'yt_video'>('yt_video');
  const [seriesTitle, setSeriesTitle] = useState('');
  const [currentSlug, setCurrentSlug] = useState('');
  const [currentPlaylistId, setCurrentPlaylistId] = useState<string | null>(null);
  const [currentEpNum, setCurrentEpNum] = useState(1);
  const [videoId, setVideoId] = useState('');
  const [mediaThumbnail, setMediaThumbnail] = useState('');
  const [mediaSubtitleMeta, setMediaSubtitleMeta] = useState('');
  const [playlist, setPlaylist] = useState<PlaylistItem[]>([]);

  // Subtitles & Track Selection State
  const [rawYouTubeCues, setRawYouTubeCues] = useState<SubtitleCue[]>([]);
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [activeSourceKind, setActiveSourceKind] =
    useState<ActiveSubtitleSourceKind>('youtube_cc');
  const [activeTrackId, setActiveTrackId] = useState<number | null>(null);
  const [communityTracks, setCommunityTracks] = useState<SavedSubtitleTrack[]>([]);
  const [personalTracks, setPersonalTracks] = useState<SavedSubtitleTrack[]>([]);
  const [sessionAiTrack, setSessionAiTrack] = useState<{
    title: string;
    cues: SubtitleCue[];
  } | null>(null);
  const [sessionUploadTrack, setSessionUploadTrack] = useState<{
    title: string;
    cues: SubtitleCue[];
  } | null>(null);
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [aiMergingStatus, setAiMergingStatus] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // Playback State
  const [activeCue, setActiveCue] = useState<SubtitleCue | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopCue, setLoopCue] = useState(false);
  const [rightTab, setRightTab] = useState<'transcript' | 'analysis' | 'episodes'>(
    'transcript'
  );

  // Auth, Favorites & Modals
  const [authStatus, setAuthStatus] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking');
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );

  // Gemini Settings & Analysis State
  const [apiKey, setApiKey] = useState(
    () => localStorage.getItem('nihongo_gemini_key') || ''
  );
  const [geminiModel, setGeminiModel] = useState(
    () => resolveActiveGeminiModel(localStorage.getItem('nihongo_gemini_model')) || DEFAULT_GEMINI_MODEL
  );
  const [aiContextTranslate, setAiContextTranslate] = useState(
    () => localStorage.getItem('kaiwatube_ai_context_translate') === '1'
  );
  const [selectedCue, setSelectedCue] = useState<SubtitleCue | null>(null);
  const [analysis, setAnalysis] = useState<JapaneseAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Refs for player & scroll loops
  const appModeRef = useRef(appMode);
  const videoIdRef = useRef(videoId);
  const loadSeqRef = useRef(0);
  const subLoadingRef = useRef(false);
  const playerRef = useRef<any>(null);
  const { uiLang, setUiLang, targetLang, learnLang, t } = useI18n();
  const [sourceLangPref, setSourceLangPref] = useState<SourceLangPreference>('auto');
  const [detectedSourceLang, setDetectedSourceLang] = useState<LearnLang>('ja');
  const [showPronunciation, setShowPronunciation] = useState<boolean>(true);
  const effectiveSourceLang: LearnLang =
    sourceLangPref === 'auto' ? detectedSourceLang : sourceLangPref;

  const reloadSubtitlesForLanguage = useCallback(
    async (nextPref: SourceLangPreference, nextTargetLang: UiLang) => {
      const vid = videoIdRef.current;
      if (!vid) return;
      const seq = ++loadSeqRef.current;
      setSubLoading(true);
      setSubError(null);
      try {
        const subRes = await fetchSubtitlesForVideo(vid, nextPref, nextTargetLang, learnLang);
        if (seq !== loadSeqRef.current) return;
        if (subRes.detectedLang) {
          setDetectedSourceLang(subRes.detectedLang);
        } else if (subRes.cues.length > 0) {
          setDetectedSourceLang(
            detectLanguageFromText(subRes.cues.slice(0, 20).map((c) => c.ja).join(' '))
          );
        }
        resetSubtitlesToYouTubeDefault(subRes.cues);
        if (subRes.cues.length === 0) {
          setSubError(subRes.error || 'Không tìm thấy phụ đề CC cho ngôn ngữ này.');
        }
      } catch (err: any) {
        if (seq === loadSeqRef.current) {
          setSubError(err?.message || 'Không thể tải lại phụ đề từ YouTube.');
        }
      } finally {
        if (seq === loadSeqRef.current) {
          setSubLoading(false);
        }
      }
    },
    [learnLang]
  );

  const prevTargetLangRef = useRef(targetLang);
  useEffect(() => {
    if (prevTargetLangRef.current !== targetLang) {
      prevTargetLangRef.current = targetLang;
      if (appModeRef.current === 'watch' && videoIdRef.current && activeSourceKind === 'youtube_cc') {
        void reloadSubtitlesForLanguage(sourceLangPref, targetLang);
      }
    }
  }, [targetLang, sourceLangPref, activeSourceKind, reloadSubtitlesForLanguage]);

  const autoplayPendingRef = useRef<number>(0);
  const desiredPlaybackRef = useRef<{ videoId: string; startSeconds: number } | null>(null);
  const cuesRef = useRef<SubtitleCue[]>([]);
  const lastCueRef = useRef<SubtitleCue | null>(null);
  const loopCueRef = useRef<boolean>(false);
  const selectedCueRef = useRef<SubtitleCue | null>(null);
  const animFrameIdRef = useRef<number | null>(null);
  const transcriptListRef = useRef<HTMLDivElement>(null);
  const isWordHoveredRef = useRef(false);
  const isStageHoveredRef = useRef(false);
  const wasPlayingBeforeHoverRef = useRef(false);
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;
  const isUserScrollingRef = useRef(false);
  const userScrollTimeoutRef = useRef<any>(null);
  const isSeekingUntilRef = useRef<number>(0);
  const seekTargetRef = useRef<number>(0);
  const pendingSeekTimeRef = useRef<number>(0);
  const lastUrlSyncedTimeRef = useRef<number>(0);
  const lastRecentSyncedTimeRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(0);
  const lastDisplayedSecRef = useRef<number>(-1);
  const timeDisplayRef = useRef<HTMLSpanElement | null>(null);
  const watchRouteRef = useRef<AppUrlState>({
    mode: 'home',
  });

  const syncCurrentTimeUi = useCallback((secFloat: number, force = false) => {
    currentTimeRef.current = secFloat;
    const whole = Math.max(0, Math.floor(secFloat));
    if (force || whole !== lastDisplayedSecRef.current) {
      lastDisplayedSecRef.current = whole;
      if (timeDisplayRef.current) {
        timeDisplayRef.current.textContent = formatPlaybackClock(secFloat);
      }
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useLayoutEffect(() => {
    if (appMode === 'watch' && timeDisplayRef.current) {
      timeDisplayRef.current.textContent = formatPlaybackClock(currentTimeRef.current);
    }
  }, [appMode, videoId]);

  useEffect(() => {
    appModeRef.current = appMode;
    if (appMode !== 'watch') {
      if (playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
        try {
          const liveT = playerRef.current.getCurrentTime();
          if (typeof liveT === 'number' && !isNaN(liveT) && liveT >= 0) {
            currentTimeRef.current = liveT;
            if (watchRouteRef.current.mode === 'watch') {
              watchRouteRef.current = { ...watchRouteRef.current, t: Math.floor(liveT) };
            }
          }
        } catch {}
      }
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {}
        playerRef.current = null;
      }
    }
  }, [appMode]);

  useEffect(() => {
    videoIdRef.current = videoId;
  }, [videoId]);

  useEffect(() => {
    cuesRef.current = cues;
  }, [cues]);

  useEffect(() => {
    loopCueRef.current = loopCue;
    selectedCueRef.current = selectedCue;
  }, [loopCue, selectedCue]);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const handleSaveStudyItem = useCallback(
    async (draft: SaveStudyDraft) => {
      const key = buildStudyItemKey(draft.itemType, draft.sourceLang, draft.front);
      if (savedStudyKeys.has(key)) {
        showToast('Đã có trong sổ tay ôn tập.');
        return;
      }
      const created = createDraftStudyItem({
        ...draft,
        meaning: draft.meaning?.trim() || draft.front,
      });
      setStudyItems((prev) => [created, ...prev]);
      showToast(t('studySaved'));
      if (currentUser) {
        try {
          const saved = await upsertStudyItemApi(created);
          setStudyItems((prev) =>
            prev.map((x) => (x.itemKey === created.itemKey ? saved : x))
          );
        } catch {
          // Keep optimistic local item
        }
      }
    },
    [currentUser, savedStudyKeys, showToast, t]
  );

  const recordRecentWatch = useCallback((item: Omit<RecentWatchItem, 'updatedAt'>) => {
    if (!item.videoId) return;
    setRecentItems((prev) => {
      const filtered = prev.filter((x) => x.videoId !== item.videoId);
      const next: RecentWatchItem[] = [
        { ...item, updatedAt: Date.now() },
        ...filtered,
      ].slice(0, 12);
      try {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const favoriteKeys = useMemo(
    () => new Set(favorites.map((f) => `${f.itemType}:${f.itemId}`)),
    [favorites]
  );

  // Refresh saved tracks for active videoId whenever videoId or auth user changes
  const refreshSavedTracks = useCallback(async (vid: string) => {
    if (!vid) return null;
    try {
      const tracks = await fetchVideoSubtitles(vid);
      setCommunityTracks(tracks.community || []);
      setPersonalTracks(tracks.personal || []);
      return tracks;
    } catch {
      return null;
    }
  }, []);

  // Load user & favorites on startup
  useEffect(() => {
    let active = true;
    void (async () => {
      const user = await fetchCurrentUser();
      if (!active) return;
      setCurrentUser(user);
      setAuthStatus(user ? 'authenticated' : 'unauthenticated');
      if (user) {
        const favs = await fetchFavorites().catch(() => []);
        if (active) setFavorites(favs);
        const localStudy = loadLocalStudyData();
        const synced =
          localStudy.items.length > 0
            ? await syncGuestStudyItemsApi(localStudy.items).catch(() => null)
            : await fetchStudyDataApi().catch(() => null);
        if (active && synced) {
          setStudyItems(synced.items);
          setStudyReviewDates((prev) =>
            Array.from(new Set([...prev, ...synced.reviewDates])).sort()
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Re-verify session on tab focus/visibility (picks up Back-Channel Logout without shared cookies)
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    let lastCheckedAt = 0;
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastCheckedAt < 5000) return;
      lastCheckedAt = now;
      void fetchCurrentUser().then((user) => {
        if (!user) {
          setAuthToken('');
          setCurrentUser(null);
          setAuthStatus('unauthenticated');
          setFavorites([]);
          setPersonalTracks([]);
        }
      });
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') recheck();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', recheck);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', recheck);
    };
  }, [authStatus]);

  useEffect(() => {
    if (videoId) {
      void refreshSavedTracks(videoId);
    }
  }, [currentUser?.id, videoId, refreshSavedTracks]);

  // --- Time Tracking Loop & URL Timestamp Persistence ---
  const startTimeTrackingLoop = () => {
    if (animFrameIdRef.current) {
      cancelAnimationFrame(animFrameIdRef.current);
    }

    const tick = () => {
      if (appModeRef.current !== 'watch') return;
      // Never read old video's clock or mutate active cues while awaiting subtitle gate
      if (subLoadingRef.current) {
        animFrameIdRef.current = requestAnimationFrame(tick);
        return;
      }

      const p = playerRef.current;
      if (p && typeof p.getCurrentTime === 'function') {
        try {
          const t = p.getCurrentTime();
          if (typeof t === 'number' && !isNaN(t)) {
            if (Date.now() < isSeekingUntilRef.current) {
              // Release seek lock early once player clock actually arrives at target
              if (Math.abs(t - seekTargetRef.current) <= 1.5) {
                isSeekingUntilRef.current = 0;
              } else {
                animFrameIdRef.current = requestAnimationFrame(tick);
                return;
              }
            }

            syncCurrentTimeUi(t);

            // Sync ?t= into URL every ~2s (never clobber pending initial seek or non-watch routes)
            if (
              pendingSeekTimeRef.current <= 0 &&
              appModeRef.current === 'watch' &&
              watchRouteRef.current.mode === 'watch' &&
              Math.abs(Math.floor(t) - lastUrlSyncedTimeRef.current) >= 2
            ) {
              const sec = Math.floor(t);
              lastUrlSyncedTimeRef.current = sec;
              watchRouteRef.current = { ...watchRouteRef.current, t: sec };
              replaceAppUrl(watchRouteRef.current);

              if (sec >= 5 && Math.abs(sec - lastRecentSyncedTimeRef.current) >= 5 && videoIdRef.current) {
                lastRecentSyncedTimeRef.current = sec;
                setRecentItems((prev) => {
                  const idx = prev.findIndex((x) => x.videoId === videoIdRef.current);
                  if (idx === -1) return prev;
                  const next = prev.map((x, i) =>
                    i === idx ? { ...x, lastTime: sec, updatedAt: Date.now() } : x
                  );
                  try {
                    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }
            }

            if (
              loopCueRef.current &&
              selectedCueRef.current &&
              t >= selectedCueRef.current.end
            ) {
              seekTargetRef.current = selectedCueRef.current.start;
              p.seekTo(selectedCueRef.current.start, true);
            }

            const matchedCue = findRestoreCueForTime(cuesRef.current, t);

            if (matchedCue !== lastCueRef.current) {
              lastCueRef.current = matchedCue;
              setActiveCue(matchedCue);
            }
          }
        } catch {}
      }
      animFrameIdRef.current = requestAnimationFrame(tick);
    };

    animFrameIdRef.current = requestAnimationFrame(tick);
  };

  // --- YouTube IFrame Player Setup ---
  const playVideoId = (vid: string, startSeconds = 0, autoplay = true) => {
    desiredPlaybackRef.current = { videoId: vid, startSeconds };
    pendingSeekTimeRef.current = startSeconds > 0 ? startSeconds : 0;
    seekTargetRef.current = startSeconds;
    lastUrlSyncedTimeRef.current = Math.floor(startSeconds);
    autoplayPendingRef.current = autoplay ? 1 : 0;
    lastCueRef.current = null;
    syncCurrentTimeUi(startSeconds, true);

    let iframeInDom = false;
    try {
      const iframe = playerRef.current?.getIframe?.();
      iframeInDom = Boolean(iframe && document.body.contains(iframe));
    } catch {
      iframeInDom = false;
    }

    if (iframeInDom && playerRef.current && typeof playerRef.current.loadVideoById === 'function') {
      try {
        // Guard against reading old video's clock during asynchronous loadVideoById transition
        isSeekingUntilRef.current = Date.now() + 1500;
        playerRef.current.loadVideoById({ videoId: vid, startSeconds: Math.max(0, startSeconds) });
        pendingSeekTimeRef.current = 0;
        startTimeTrackingLoop();
        return;
      } catch {}
    }
    initPlayer(vid, startSeconds);
  };

  const initPlayer = (vid: string, startSeconds = 0) => {
    if (subLoadingRef.current) return;
    const el = document.getElementById('youtube-player-element');
    if (!el) return;

    desiredPlaybackRef.current = { videoId: vid, startSeconds };

    if (window.YT?.Player) {
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {}
        playerRef.current = null;
      }

      const startSec = Math.max(0, Math.floor(startSeconds));
      seekTargetRef.current = startSeconds;
      if (startSeconds > 0) {
        // Guard first tracking ticks until YouTube player actually arrives at startSec
        isSeekingUntilRef.current = Date.now() + 1500;
      }
      playerRef.current = new window.YT.Player('youtube-player-element', {
        videoId: vid,
        playerVars: {
          autoplay: autoplayPendingRef.current,
          modestbranding: 1,
          rel: 0,
          enablejsapi: 1,
          start: startSec > 0 ? startSec : undefined,
          origin: window.location.origin,
        },
        events: {
          onReady: (ev: any) => {
            if (subLoadingRef.current) {
              try {
                ev.target.pauseVideo?.();
              } catch {}
              return;
            }
            const resumeTarget = pendingSeekTimeRef.current > 0 ? pendingSeekTimeRef.current : startSeconds;
            let actualTime = 0;
            try {
              const t = ev.target.getCurrentTime?.();
              if (typeof t === 'number' && !isNaN(t)) actualTime = t;
            } catch {}
            if (
              pendingSeekTimeRef.current > 0 ||
              (resumeTarget > 0 && Math.abs(actualTime - resumeTarget) > 1.5)
            ) {
              seekTargetRef.current = resumeTarget;
              isSeekingUntilRef.current = Date.now() + 1500;
              try {
                ev.target.seekTo(resumeTarget, true);
                syncCurrentTimeUi(resumeTarget, true);
              } catch {}
            }
            pendingSeekTimeRef.current = 0;
            if (autoplayPendingRef.current === 1) {
              try {
                ev.target.playVideo?.();
              } catch {}
            }
            startTimeTrackingLoop();
          },
          onStateChange: (event: any) => {
            const playingNow = event.data === window.YT.PlayerState.PLAYING;
            if (
              (subLoadingRef.current || isWordHoveredRef.current || isStageHoveredRef.current) &&
              playingNow
            ) {
              if (isWordHoveredRef.current || isStageHoveredRef.current) {
                wasPlayingBeforeHoverRef.current = true;
              }
              try {
                event.target.pauseVideo?.();
              } catch {}
              isPlayingRef.current = false;
              setIsPlaying(false);
              return;
            }
            isPlayingRef.current = playingNow;
            setIsPlaying(playingNow);
            startTimeTrackingLoop();
          },
        },
      });
    } else {
      if (!document.getElementById('yt-iframe-api-script')) {
        const tag = document.createElement('script');
        tag.id = 'yt-iframe-api-script';
        tag.src = 'https://www.youtube.com/iframe_api';
        document.body.appendChild(tag);
      }
      window.onYouTubeIframeAPIReady = () => {
        if (!subLoadingRef.current && appModeRef.current === 'watch') {
          const target = desiredPlaybackRef.current;
          if (target) {
            initPlayer(target.videoId, target.startSeconds);
          } else {
            initPlayer(vid, startSeconds);
          }
        }
      };
    }
  };

  // --- Auto Scroll Transcript ---
  const scrollToActiveCue = (
    cue: SubtitleCue | null,
    behavior: ScrollBehavior = 'smooth',
    force = false
  ) => {
    if (!cue) return;
    if (!force && (isWordHoveredRef.current || isUserScrollingRef.current)) return;
    const container = transcriptListRef.current;
    if (!container) return;

    const activeEl = document.getElementById(`cue-${cue.id}`);
    if (!activeEl) return;

    const activeTop = activeEl.offsetTop;
    const clientHeight = container.clientHeight;
    const currentCues = cuesRef.current.length > 0 ? cuesRef.current : cues;
    const cueIdx = currentCues.findIndex((c) => c.id === cue.id);

    const targetMinus2 = cueIdx >= 2 ? currentCues[cueIdx - 2] : null;
    const minus2El = targetMinus2 ? document.getElementById(`cue-${targetMinus2.id}`) : null;

    let targetScrollTop = minus2El
      ? minus2El.offsetTop - 12
      : activeTop - Math.min(240, clientHeight * 0.33);

    const targetPlus2 =
      cueIdx !== -1 && cueIdx + 2 < currentCues.length ? currentCues[cueIdx + 2] : null;
    const plus2El = targetPlus2 ? document.getElementById(`cue-${targetPlus2.id}`) : null;

    if (plus2El) {
      const plus2Bottom = plus2El.offsetTop + plus2El.offsetHeight;
      targetScrollTop = Math.max(targetScrollTop, plus2Bottom - clientHeight + 28);
    } else {
      const targetPlus1 =
        cueIdx !== -1 && cueIdx + 1 < currentCues.length ? currentCues[cueIdx + 1] : null;
      const plus1El = targetPlus1 ? document.getElementById(`cue-${targetPlus1.id}`) : null;
      if (plus1El) {
        const plus1Bottom = plus1El.offsetTop + plus1El.offsetHeight;
        targetScrollTop = Math.max(targetScrollTop, plus1Bottom - clientHeight + 28);
      }
    }

    targetScrollTop = Math.min(targetScrollTop, activeTop - 12);
    targetScrollTop = Math.max(0, targetScrollTop);

    const effectiveBehavior: ScrollBehavior =
      behavior === 'smooth' && Math.abs(container.scrollTop - targetScrollTop) > clientHeight * 2
        ? 'auto'
        : behavior;
    container.scrollTo({ top: targetScrollTop, behavior: effectiveBehavior });
  };

  useEffect(() => {
    if (appMode === 'watch' && rightTab === 'transcript' && !subLoading && activeCue) {
      scrollToActiveCue(activeCue, 'smooth');
    }
  }, [activeCue?.id]);

  // Restore scroll immediately to the active/current segment cue whenever returning
  // from another right-panel tab (AI / Playlist), another app page, subtitle gate, or track change.
  useEffect(() => {
    if (appMode !== 'watch' || rightTab !== 'transcript' || subLoading) return;
    const currentCues = cuesRef.current.length > 0 ? cuesRef.current : cues;
    if (currentCues.length === 0) return;

    isUserScrollingRef.current = false;
    isWordHoveredRef.current = false;
    isStageHoveredRef.current = false;
    clearTimeout(userScrollTimeoutRef.current);

    const targetCue =
      (activeCue && currentCues.some((c) => c.id === activeCue.id) ? activeCue : null) ||
      findRestoreCueForTime(currentCues, currentTimeRef.current);
    if (!targetCue) return;

    let innerRafId = 0;
    const outerRafId = requestAnimationFrame(() => {
      const container = transcriptListRef.current;
      if (container && container.clientHeight === 0) {
        innerRafId = requestAnimationFrame(() => scrollToActiveCue(targetCue, 'auto', true));
        return;
      }
      scrollToActiveCue(targetCue, 'auto', true);
    });

    return () => {
      cancelAnimationFrame(outerRafId);
      if (innerRafId) cancelAnimationFrame(innerRafId);
    };
  }, [appMode, rightTab, subLoading, activeSourceKind, activeTrackId, videoId]);

  // --- Shared Video Subtitle Track Setter (Always defaults to YouTube CC) ---
  const resetSubtitlesToYouTubeDefault = (ytCues: SubtitleCue[]) => {
    const normalized = normalizeCueTimings(ytCues);
    setRawYouTubeCues(normalized);
    setCues(normalized);
    cuesRef.current = normalized;
    setActiveSourceKind('youtube_cc');
    setActiveTrackId(null);
    setSessionAiTrack(null);
    setSessionUploadTrack(null);
    setEditMode(false);
    setHasUnsavedEdits(false);
    lastCueRef.current = null;

    const targetTime = pendingSeekTimeRef.current;
    if (normalized.length > 0) {
      const activeMatch = targetTime > 0 ? findRestoreCueForTime(normalized, targetTime) : null;
      setSelectedCue(activeMatch || normalized[0]);
      setActiveCue(activeMatch);
      if (activeMatch) lastCueRef.current = activeMatch;
    } else {
      setSelectedCue(null);
      setActiveCue(null);
    }
  };

  const activateSavedFallbackTrack = (
    kind: 'user_saved' | 'community',
    track: SavedSubtitleTrack
  ) => {
    const normalized = normalizeCueTimings(track.cues);
    setCues(normalized);
    cuesRef.current = normalized;
    setActiveSourceKind(kind);
    setActiveTrackId(track.id);
    setSessionAiTrack(null);
    setSessionUploadTrack(null);
    setEditMode(false);
    setHasUnsavedEdits(false);
    lastCueRef.current = null;

    const targetTime = pendingSeekTimeRef.current;
    const activeMatch = targetTime > 0 ? findRestoreCueForTime(normalized, targetTime) : null;
    setSelectedCue(activeMatch || normalized[0] || null);
    setActiveCue(activeMatch);
    if (activeMatch) lastCueRef.current = activeMatch;
    setSubError(null);
  };

  // --- Apply & Immediately Re-Sync Active Cue When Switching/Updating Tracks ---
  const applyTrackCues = (rawNext: SubtitleCue[]): SubtitleCue[] => {
    const normalized = normalizeCueTimings(rawNext);
    setCues(normalized);
    cuesRef.current = normalized;
    lastCueRef.current = null;

    let liveTime = currentTimeRef.current;
    try {
      const t = playerRef.current?.getCurrentTime?.();
      if (typeof t === 'number' && !isNaN(t)) liveTime = t;
    } catch {}

    const matched = findRestoreCueForTime(normalized, liveTime);
    setActiveCue(matched);
    if (matched) {
      lastCueRef.current = matched;
      setSelectedCue(matched);
    } else if (normalized.length > 0) {
      setSelectedCue(normalized[0]);
    }
    return normalized;
  };

  // --- Gate Playback Until Subtitles Finish Loading (Prevents Video/Subtitle Desync) ---
  const beginSubtitleGate = (startSec: number) => {
    pendingSeekTimeRef.current = startSec > 0 ? startSec : 0;
    seekTargetRef.current = startSec;
    isSeekingUntilRef.current = 0;
    lastUrlSyncedTimeRef.current = Math.floor(startSec);
    syncCurrentTimeUi(startSec, true);
    subLoadingRef.current = true;
    setSubLoading(true);
    setSubError(null);
    setIsPlaying(false);
    setCues([]);
    cuesRef.current = [];
    setActiveCue(null);
    setSelectedCue(null);
    lastCueRef.current = null;
    if (playerRef.current) {
      try {
        playerRef.current.pauseVideo?.();
      } catch {}
    }
  };

  // --- Route Loaders ---
  const loadSeries = async (
    slug: string,
    ep: number = 1,
    opts: { startTime?: number; syncUrl?: 'push' | 'replace' | 'none' } = {}
  ) => {
    if (!isValidAkaiwaSlug(slug)) {
      showToast('Slug Anime không hợp lệ.');
      setAppMode('home');
      replaceAppUrl({ mode: 'home' });
      return;
    }
    const seq = ++loadSeqRef.current;
    const startSec = opts.startTime || 0;
    const syncUrl = opts.syncUrl || 'push';

    setAppMode('watch');
    setRightTab('transcript');
    setSourceKind('anime');
    setCurrentPlaylistId(null);
    beginSubtitleGate(startSec);

    const nextRoute: AppUrlState = { mode: 'watch', anime: slug, ep, t: startSec };
    watchRouteRef.current = nextRoute;
    if (syncUrl === 'push') pushAppUrl(nextRoute);
    else if (syncUrl === 'replace') replaceAppUrl(nextRoute);

    try {
      const data = await fetchAkaiwaSeriesData(slug, ep);
      if (seq !== loadSeqRef.current) return;
      if (data.error) {
        setSubError(data.error);
        subLoadingRef.current = false;
        setSubLoading(false);
        return;
      }
      setSeriesTitle(data.title);
      setCurrentSlug(data.slug);
      setCurrentEpNum(data.currentEp);
      setPlaylist(data.playlist);
      setMediaSubtitleMeta(`${data.playlist.length} tập`);
      syncCurrentTimeUi(startSec, true);

      resetSubtitlesToYouTubeDefault(data.cues);
      subLoadingRef.current = false;
      setSubLoading(false);

      if (data.videoId) {
        setVideoId(data.videoId);
        setMediaThumbnail(`https://i.ytimg.com/vi/${data.videoId}/mqdefault.jpg`);
        playVideoId(data.videoId, startSec, true);
        void refreshSavedTracks(data.videoId);
      }
    } catch (e: any) {
      if (seq !== loadSeqRef.current) return;
      setSubError(e?.message || 'Không thể tải Anime.');
      subLoadingRef.current = false;
      setSubLoading(false);
    }
  };

  const loadYouTubeVideo = async (
    vid: string,
    opts: {
      playlistId?: string | null;
      startTime?: number;
      titleHint?: string;
      syncUrl?: 'push' | 'replace' | 'none';
      preservePlaylist?: boolean;
    } = {}
  ) => {
    if (!isValidYouTubeVideoId(vid)) {
      showToast('Mã video YouTube không hợp lệ.');
      setAppMode('home');
      replaceAppUrl({ mode: 'home' });
      return;
    }
    const seq = ++loadSeqRef.current;
    const startSec = opts.startTime || 0;
    const syncUrl = opts.syncUrl || 'push';
    const activeListId =
      opts.playlistId !== undefined
        ? opts.playlistId
        : opts.preservePlaylist
        ? currentPlaylistId
        : null;

    setAppMode('watch');
    setRightTab('transcript');
    setSourceKind(activeListId ? 'yt_playlist' : 'yt_video');
    if (!opts.preservePlaylist && opts.playlistId === undefined) {
      setCurrentPlaylistId(null);
      setPlaylist([]);
    } else if (activeListId) {
      setCurrentPlaylistId(activeListId);
    }

    const nextRoute: AppUrlState = activeListId
      ? { mode: 'watch', list: activeListId, v: vid, t: startSec }
      : { mode: 'watch', v: vid, t: startSec };
    watchRouteRef.current = nextRoute;
    if (syncUrl === 'push') pushAppUrl(nextRoute);
    else if (syncUrl === 'replace') replaceAppUrl(nextRoute);

    setVideoId(vid);
    setCurrentEpNum(0);
    syncCurrentTimeUi(startSec, true);
    if (opts.titleHint) setSeriesTitle(opts.titleHint);
    beginSubtitleGate(startSec);

    // Fetch subtitles & metadata BEFORE starting video playback so image and subtitles start in sync
    try {
      const [subRes, meta, savedTracks] = await Promise.all([
        fetchSubtitlesForVideo(vid, sourceLangPref, targetLang, learnLang),
        fetchVideoMetadata(vid),
        refreshSavedTracks(vid),
      ]);

      if (seq !== loadSeqRef.current) return;
      if (subRes.detectedLang) {
        setDetectedSourceLang(subRes.detectedLang);
      } else if (subRes.cues.length > 0) {
        setDetectedSourceLang(detectLanguageFromText(subRes.cues.slice(0, 20).map((c) => c.ja).join(' ')));
      }

      const resolvedTitle = opts.titleHint || meta?.title || `Video (${vid})`;
      const resolvedThumb = meta?.thumbnail || `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`;
      const resolvedAuthor = meta?.author || 'YouTube';

      if (!activeListId) {
        setSeriesTitle(resolvedTitle);
        setMediaThumbnail(resolvedThumb);
        setMediaSubtitleMeta(resolvedAuthor);
      }

      recordRecentWatch({
        videoId: vid,
        listId: activeListId || undefined,
        title: resolvedTitle,
        author: resolvedAuthor,
        thumbnail: resolvedThumb,
        lastTime: startSec,
      });

      resetSubtitlesToYouTubeDefault(subRes.cues);
      if (subRes.cues.length === 0) {
        const fallbackPersonal = savedTracks?.personal?.find((t) => (t.cues?.length || 0) > 0);
        const fallbackCommunity = savedTracks?.community?.find((t) => (t.cues?.length || 0) > 0);
        if (fallbackPersonal) {
          activateSavedFallbackTrack('user_saved', fallbackPersonal);
        } else if (fallbackCommunity) {
          activateSavedFallbackTrack('community', fallbackCommunity);
        } else {
          setSubError(subRes.error || 'Video YouTube này không có phụ đề CC.');
        }
      }

      subLoadingRef.current = false;
      setSubLoading(false);
      playVideoId(vid, startSec, true);
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      setSubError(err?.message || 'Không thể tải phụ đề cho video này.');
      subLoadingRef.current = false;
      setSubLoading(false);
      playVideoId(vid, startSec, true);
    }
  };

  const loadYouTubePlaylist = async (
    listId: string,
    opts: {
      videoId?: string;
      startTime?: number;
      syncUrl?: 'push' | 'replace' | 'none';
    } = {}
  ) => {
    if (!isValidYouTubePlaylistId(listId)) {
      showToast('Mã playlist YouTube không hợp lệ.');
      setAppMode('home');
      replaceAppUrl({ mode: 'home' });
      return;
    }
    const seq = ++loadSeqRef.current;
    const startSec = opts.startTime || 0;
    const syncUrl = opts.syncUrl || 'push';

    setAppMode('watch');
    setSourceKind('yt_playlist');
    setCurrentPlaylistId(listId);
    beginSubtitleGate(startSec);

    try {
      const pl = await fetchYouTubePlaylistData(listId);
      if (seq !== loadSeqRef.current) return;
      setSeriesTitle(pl.title);
      setMediaThumbnail(pl.thumbnail);
      setMediaSubtitleMeta(`${pl.playlist.length} video • ${pl.author || 'Playlist'}`);
      setPlaylist(pl.playlist);

      const targetVid =
        opts.videoId && pl.playlist.some((item) => item.videoId === opts.videoId)
          ? opts.videoId
          : opts.videoId || pl.playlist[0]?.videoId;

      if (!targetVid) {
        setSubError('Playlist này không có video khả dụng.');
        subLoadingRef.current = false;
        setSubLoading(false);
        return;
      }

      const activeItem = pl.playlist.find((p) => p.videoId === targetVid);
      if (activeItem) setCurrentEpNum(activeItem.ep_number);

      await loadYouTubeVideo(targetVid, {
        playlistId: listId,
        startTime: startSec,
        titleHint: pl.title,
        syncUrl,
        preservePlaylist: true,
      });
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      setSubError(err?.message || 'Không thể tải Playlist YouTube.');
      subLoadingRef.current = false;
      setSubLoading(false);
    }
  };

  const applyRouteState = async (
    state: AppUrlState,
    syncUrl: 'push' | 'replace' | 'none' = 'none'
  ) => {
    if (state.mode === 'home') {
      setAppMode('home');
      if (syncUrl === 'push') pushAppUrl(state);
      else if (syncUrl === 'replace') replaceAppUrl(state);
      return;
    }
    if (state.mode === 'search') {
      const q = state.q || '';
      setSearchQuery(q);
      setUrlInput(q);
      setAppMode('search');
      if (syncUrl === 'push') pushAppUrl(state);
      else if (syncUrl === 'replace') replaceAppUrl(state);
      return;
    }
    if (state.mode === 'favorites') {
      setAppMode('favorites');
      if (syncUrl === 'push') pushAppUrl(state);
      else if (syncUrl === 'replace') replaceAppUrl(state);
      return;
    }
    if (state.mode === 'study') {
      setAppMode('study');
      if (syncUrl === 'push') pushAppUrl(state);
      else if (syncUrl === 'replace') replaceAppUrl(state);
      return;
    }
    if (state.mode === 'not_found') {
      setAppMode('not_found');
      return;
    }

    if (state.anime) {
      await loadSeries(state.anime, state.ep || 1, {
        startTime: state.t || 0,
        syncUrl,
      });
    } else if (state.list) {
      await loadYouTubePlaylist(state.list, {
        videoId: state.v,
        startTime: state.t || 0,
        syncUrl,
      });
    } else if (state.v) {
      await loadYouTubeVideo(state.v, {
        startTime: state.t || 0,
        syncUrl,
      });
    } else {
      setAppMode('home');
      if (syncUrl === 'replace') replaceAppUrl({ mode: 'home' });
    }
  };

  // Mount: Restore exact URL state (F5 Persistence!) + Register Browser Back/Forward listener
  useEffect(() => {
    const initial = parseAppUrl(window.location);
    void applyRouteState(initial, 'replace');

    const handlePopState = () => {
      const next = parseAppUrl(window.location);
      void applyRouteState(next, 'none');
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      if (animFrameIdRef.current) cancelAnimationFrame(animFrameIdRef.current);
    };
  }, []);

  // Ensure YouTube player mounts ONLY after subtitles finish loading (prevents image/subtitle desync)
  useEffect(() => {
    if (appMode === 'watch' && videoId && !subLoading && !subLoadingRef.current) {
      const el = document.getElementById('youtube-player-element');
      if (el && el.tagName === 'DIV') {
        const resumeAt = pendingSeekTimeRef.current > 0 ? pendingSeekTimeRef.current : currentTimeRef.current;
        initPlayer(videoId, resumeAt);
      }
    }
  }, [appMode, videoId, subLoading]);

  const goHome = () => {
    setAppMode('home');
    pushAppUrl({ mode: 'home' });
  };

  const returnToWatchPlayer = () => {
    if (videoId && watchRouteRef.current.mode === 'watch') {
      isUserScrollingRef.current = false;
      isWordHoveredRef.current = false;
      isStageHoveredRef.current = false;
      clearTimeout(userScrollTimeoutRef.current);
      if (currentTimeRef.current > 0) {
        watchRouteRef.current = {
          ...watchRouteRef.current,
          t: Math.floor(currentTimeRef.current),
        };
      }
      setAppMode('watch');
      pushAppUrl(watchRouteRef.current);
    } else {
      goHome();
    }
  };

  // --- Header Omnibox Handler (URL Paste OR YouTube Search) ---
  const handleLoadUrlOrSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) {
      setSearchQuery('');
      setAppMode('search');
      pushAppUrl({ mode: 'search', q: '' });
      return;
    }

    const akaiwa = parseAkaiwaUrl(raw);
    if (akaiwa.slug) {
      await loadSeries(akaiwa.slug, akaiwa.ep, { syncUrl: 'push' });
      return;
    }

    const yt = parseYouTubeUrl(raw);
    if (yt.playlistId) {
      await loadYouTubePlaylist(yt.playlistId, {
        videoId: yt.videoId || undefined,
        startTime: yt.startSeconds,
        syncUrl: 'push',
      });
      return;
    }
    if (yt.videoId) {
      await loadYouTubeVideo(yt.videoId, {
        startTime: yt.startSeconds,
        syncUrl: 'push',
      });
      return;
    }

    // Otherwise open live YouTube Search directly!
    setSearchQuery(raw);
    setAppMode('search');
    pushAppUrl({ mode: 'search', q: raw });
  };

  // --- Upload .SRT / .VTT Handler (Same flow: immediate playback + auto-save personal if logged in + community publish for authorized) ---
  const handleUploadSubtitle = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!/\.(srt|vtt)$/i.test(file.name)) {
      showToast('Chỉ hỗ trợ định dạng tệp phụ đề .SRT hoặc .VTT.');
      return;
    }
    if (file.size > MAX_SUBTITLE_UPLOAD_BYTES) {
      showToast('Tệp phụ đề vượt quá giới hạn tối đa 2 MB.');
      return;
    }
    const text = await file.text();
    let parsed = parseSrtOrVtt(text);
    if (parsed.length === 0) {
      showToast('File phụ đề không hợp lệ hoặc không có câu thoại nào.');
      return;
    }

    const detectedUploadLang: LearnLang =
      sourceLangPref === 'auto'
        ? detectLanguageFromText(parsed.slice(0, 20).map((c) => c.ja).join(' '))
        : sourceLangPref;
    setDetectedSourceLang(detectedUploadLang);

    // Fill target-language translations automatically if file only has source lines
    const missingViIndices = parsed
      .map((c, idx) => (!c.vi ? idx : -1))
      .filter((idx) => idx !== -1);
    if (missingViIndices.length > 0 && detectedUploadLang !== targetLang) {
      const textsToTranslate = missingViIndices.map((idx) => parsed[idx].ja);
      const translations = await translateBatchServer(textsToTranslate, detectedUploadLang, targetLang);
      parsed = parsed.map((c) => ({ ...c }));
      missingViIndices.forEach((cueIdx, tIdx) => {
        if (translations[tIdx]) parsed[cueIdx].vi = translations[tIdx];
      });
    }

    parsed = applyTrackCues(parsed);
    setSubError(null);
    setRightTab('transcript');
    setHasUnsavedEdits(false);

    if (currentUser && videoId) {
      try {
        const saved = await savePersonalSubtitle({
          videoId,
          title: file.name.replace(/\.(srt|vtt)$/i, ''),
          sourceType: 'uploaded',
          cues: parsed,
          sourceLang: detectedUploadLang,
          targetLang,
        });
        await refreshSavedTracks(videoId);
        setActiveSourceKind('user_saved');
        setActiveTrackId(saved.id);
        showToast(`Đã nạp và lưu "${file.name}" vào tài khoản cá nhân.`);
        return;
      } catch {}
    }

    setSessionUploadTrack({ title: file.name, cues: parsed });
    setActiveSourceKind('session_upload');
    setActiveTrackId(null);
    showToast(`Đã nạp "${file.name}" (phiên hiện tại). Đăng nhập để lưu lâu dài.`);
  };

  // --- AI Subtitle Merging Handler ---
  const handleRunAiMerge = async () => {
    if (!apiKey.trim()) {
      setShowSettings(true);
      showToast('Vui lòng nhập Gemini API Key trong Cài đặt để dùng AI gộp câu.');
      return;
    }
    const sourceCues = rawYouTubeCues.length > 0 ? rawYouTubeCues : cues;
    if (sourceCues.length === 0) {
      showToast('Video chưa có phụ đề gốc để AI gộp câu.');
      return;
    }

    setAiMergingStatus('Đang chuẩn bị dữ liệu phụ đề...');
    setRightTab('transcript');
    try {
      const merged = applyTrackCues(
        await mergeSubtitlesWithGemini(
          apiKey,
          sourceCues,
          geminiModel,
          (_stage, detail) => setAiMergingStatus(detail),
          effectiveSourceLang,
          targetLang,
          aiContextTranslate
        )
      );

      setSubError(null);
      setHasUnsavedEdits(false);

      if (currentUser && videoId) {
        const saved = await savePersonalSubtitle({
          videoId,
          title: 'AI Gộp câu thông minh',
          sourceType: 'ai_merged',
          cues: merged,
          sourceLang: effectiveSourceLang,
          targetLang,
        });
        await refreshSavedTracks(videoId);
        setActiveSourceKind('user_saved');
        setActiveTrackId(saved.id);
        showToast(
          `AI đã gộp ${sourceCues.length} dòng → ${merged.length} câu hoàn chỉnh và lưu vào tài khoản của bạn!`
        );
      } else {
        setSessionAiTrack({ title: 'AI Gộp câu (Chưa lưu)', cues: merged });
        setActiveSourceKind('session_ai');
        setActiveTrackId(null);
        showToast(
          `AI đã gộp thành ${merged.length} câu hoàn chỉnh! Đăng nhập để lưu bản sub này.`
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Lỗi khi chạy AI gộp phụ đề.');
    } finally {
      setAiMergingStatus(null);
    }
  };

  // --- Inline Cue Fix (Edit JA/VI & Merge with Next Cue) ---
  const handleUpdateCueField = (idx: number, field: 'ja' | 'vi', val: string) => {
    setCues((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, [field]: val } : c))
    );
    setHasUnsavedEdits(true);
  };

  const handleMergeWithNextCue = (idx: number) => {
    if (idx >= cues.length - 1) return;
    setCues((prev) => {
      const cur = prev[idx];
      const next = prev[idx + 1];
      const combined: SubtitleCue = {
        ...cur,
        end: Math.max(cur.end, next.end),
        ja: `${cur.ja}${next.ja}`.trim(),
        vi: [cur.vi, next.vi].filter(Boolean).join(' '),
      };
      return [...prev.slice(0, idx), combined, ...prev.slice(idx + 2)];
    });
    setHasUnsavedEdits(true);
  };

  const handleDeleteCueLine = (idx: number) => {
    if (cues.length <= 1) return;
    setCues((prev) => prev.filter((_, i) => i !== idx));
    setHasUnsavedEdits(true);
  };

  const handleSaveInlineEdits = async () => {
    if (!currentUser || !videoId) {
      showToast('Đã áp dụng trên phiên hiện tại (đăng nhập để lưu vào tài khoản).');
      setHasUnsavedEdits(false);
      return;
    }

    try {
      if (activeSourceKind === 'community' && activeTrackId) {
        await updateCommunitySubtitle(activeTrackId, { cues });
        await refreshSavedTracks(videoId);
        setHasUnsavedEdits(false);
        showToast('Đã cập nhật bản phụ đề Cộng đồng!');
        return;
      }

      const activePersonal = personalTracks.find((t) => t.id === activeTrackId);
      const sourceType =
        activePersonal?.sourceType ||
        (activeSourceKind === 'session_upload' ? 'uploaded' : 'ai_merged');
      const title =
        activePersonal?.title ||
        (sourceType === 'uploaded' ? 'Sub tự nạp đã chỉnh sửa' : 'Sub AI đã chỉnh sửa');

      const saved = await savePersonalSubtitle({
        videoId,
        title,
        sourceType,
        cues,
      });
      await refreshSavedTracks(videoId);
      setActiveSourceKind('user_saved');
      setActiveTrackId(saved.id);
      setHasUnsavedEdits(false);
      showToast('Đã lưu chỉnh sửa phụ đề vào tài khoản cá nhân!');
    } catch (err: any) {
      showToast(err?.message || 'Không thể lưu chỉnh sửa.');
    }
  };

  // --- Player Navigation ---
  const jumpToCue = (cue: SubtitleCue) => {
    seekTargetRef.current = cue.start;
    isSeekingUntilRef.current = Date.now() + 900;
    setSelectedCue(cue);
    setActiveCue(cue);
    lastCueRef.current = cue;
    syncCurrentTimeUi(cue.start, true);
    if (playerRef.current && typeof playerRef.current.seekTo === 'function') {
      playerRef.current.seekTo(cue.start, true);
    }
    if (watchRouteRef.current.mode === 'watch') {
      lastUrlSyncedTimeRef.current = Math.floor(cue.start);
      replaceAppUrl({ ...watchRouteRef.current, t: Math.floor(cue.start) });
    }
    scrollToActiveCue(cue, 'smooth', true);
  };

  const stepCue = (dir: -1 | 1) => {
    const currentId = activeCue?.id || selectedCue?.id;
    const idx = cues.findIndex((c) => c.id === currentId);
    const next = cues[idx + dir];
    if (next) jumpToCue(next);
  };

  const handleAnalyzeCue = async (cue: SubtitleCue) => {
    if (playerRef.current && typeof playerRef.current.pauseVideo === 'function') {
      try {
        playerRef.current.pauseVideo();
        setIsPlaying(false);
      } catch {}
    }

    setSelectedCue(cue);
    setRightTab('analysis');
    setAnalyzing(true);
    setAnalysisError(null);

    try {
      if (!cue.vi && effectiveSourceLang !== targetLang) {
        const vi = await quickTranslateJaToVi(cue.ja, effectiveSourceLang, targetLang);
        if (vi) {
          setCues((prev) => prev.map((c) => (c.id === cue.id ? { ...c, vi } : c)));
        }
      }
      if (!apiKey) {
        setAnalysisError(
          'Vui lòng nhập Gemini API Key trong Cài đặt để AI phân tích cấu trúc ngữ pháp, chiết tự bộ thủ và mẹo nhớ.'
        );
        return;
      }
      const res = await analyzeJapaneseWithGemini(
        apiKey,
        cue.ja,
        geminiModel,
        effectiveSourceLang,
        targetLang
      );
      setAnalysis(res);
    } catch (err: any) {
      setAnalysisError(err?.message || 'Lỗi phân tích.');
    } finally {
      setAnalyzing(false);
    }
  };

  // Stable callbacks so React.memo skips re-rendering all cues when activeCue changes
  const jumpToCueRef = useRef(jumpToCue);
  jumpToCueRef.current = jumpToCue;
  const analyzeCueRef = useRef(handleAnalyzeCue);
  analyzeCueRef.current = handleAnalyzeCue;
  const mergeCueRef = useRef(handleMergeWithNextCue);
  mergeCueRef.current = handleMergeWithNextCue;
  const deleteCueRef = useRef(handleDeleteCueLine);
  deleteCueRef.current = handleDeleteCueLine;
  const updateCueFieldRef = useRef(handleUpdateCueField);
  updateCueFieldRef.current = handleUpdateCueField;

  const syncHoverPause = useCallback(() => {
    const shouldHoverPause = isWordHoveredRef.current || isStageHoveredRef.current;
    const player = playerRef.current;
    if (!player) return;

    if (shouldHoverPause) {
      try {
        const state = typeof player.getPlayerState === 'function' ? player.getPlayerState() : -1;
        const currentlyPlaying = state === 1 || state === 3 || isPlayingRef.current;
        if (currentlyPlaying) {
          wasPlayingBeforeHoverRef.current = true;
          if (typeof player.pauseVideo === 'function') {
            player.pauseVideo();
            isPlayingRef.current = false;
            setIsPlaying(false);
          }
        }
      } catch {}
    } else if (wasPlayingBeforeHoverRef.current) {
      wasPlayingBeforeHoverRef.current = false;
      try {
        if (typeof player.playVideo === 'function') {
          player.playVideo();
          isPlayingRef.current = true;
          setIsPlaying(true);
        }
      } catch {}
    }
  }, []);

  const handleWordHoverChange = useCallback(
    (hovered: boolean) => {
      isWordHoveredRef.current = hovered;
      syncHoverPause();
    },
    [syncHoverPause]
  );

  const handleStageHoverChange = useCallback(
    (hovered: boolean) => {
      isStageHoveredRef.current = hovered;
      syncHoverPause();
    },
    [syncHoverPause]
  );
  const handleTranscriptJump = useCallback((cue: SubtitleCue) => {
    jumpToCueRef.current(cue);
  }, []);
  const handleTranscriptAnalyze = useCallback((cue: SubtitleCue) => {
    void analyzeCueRef.current(cue);
  }, []);
  const handleTranscriptMergeBelow = useCallback((idx: number) => {
    mergeCueRef.current(idx);
  }, []);
  const handleTranscriptDeleteLine = useCallback((idx: number) => {
    deleteCueRef.current(idx);
  }, []);
  const handleTranscriptUpdateField = useCallback(
    (idx: number, field: 'ja' | 'vi', val: string) => {
      updateCueFieldRef.current(idx, field, val);
    },
    []
  );

  // --- Favorites Toggle Helper ---
  const handleToggleFavorite = async (item: {
    itemType: FavoriteItemType;
    itemId: string;
    title: string;
    subtitle?: string;
    thumbnail?: string;
    meta?: Record<string, any>;
  }) => {
    if (!currentUser) {
      setShowAuthModal(true);
      showToast('Hãy đăng nhập để lưu mục Yêu thích về tài khoản của bạn.');
      return;
    }

    const key = `${item.itemType}:${item.itemId}`;
    try {
      if (favoriteKeys.has(key)) {
        await deleteFavorite(item.itemType, item.itemId);
        setFavorites((prev) =>
          prev.filter((f) => !(f.itemType === item.itemType && f.itemId === item.itemId))
        );
        showToast('Đã bỏ khỏi mục Yêu thích.');
      } else {
        const saved = await saveFavorite(item);
        setFavorites((prev) => [saved, ...prev]);
        showToast(`Đã lưu "${item.title}" vào Yêu thích!`);
      }
    } catch (err: any) {
      showToast(err?.message || 'Không thể cập nhật Yêu thích.');
    }
  };

  const currentMediaFavoritePayload = useMemo(() => {
    if (sourceKind === 'anime' && currentSlug) {
      return {
        itemType: 'anime' as FavoriteItemType,
        itemId: currentSlug,
        title: seriesTitle,
        subtitle: `${playlist.length} tập • Anime`,
        thumbnail: mediaThumbnail,
        meta: { lastEp: currentEpNum },
      };
    }
    if (sourceKind === 'yt_playlist' && currentPlaylistId) {
      return {
        itemType: 'playlist' as FavoriteItemType,
        itemId: currentPlaylistId,
        title: seriesTitle,
        subtitle: mediaSubtitleMeta || `${playlist.length} video`,
        thumbnail: mediaThumbnail,
        meta: { lastVideoId: videoId },
      };
    }
    return {
      itemType: 'video' as FavoriteItemType,
      itemId: videoId,
      title: seriesTitle,
      subtitle: mediaSubtitleMeta || 'YouTube Video',
      thumbnail: mediaThumbnail || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      meta: {},
    };
  }, [
    sourceKind,
    currentSlug,
    currentPlaylistId,
    videoId,
    seriesTitle,
    playlist.length,
    mediaThumbnail,
    mediaSubtitleMeta,
    currentEpNum,
  ]);

  const isCurrentMediaFavorited = favoriteKeys.has(
    `${currentMediaFavoritePayload.itemType}:${currentMediaFavoritePayload.itemId}`
  );

  const renderSidebarNav = (collapsed: boolean, closeMobileDrawer = false) => (
    <>
      <nav className="space-y-1 w-full" aria-label="Điều hướng chính">
        <button
          type="button"
          onClick={() => {
            goHome();
            if (closeMobileDrawer) setMobileMenuOpen(false);
          }}
          aria-current={appMode === 'home' ? 'page' : undefined}
          className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
          title="Trang chủ"
        >
          <Home strokeWidth={1.5} />
          {!collapsed && <span className="truncate">Trang chủ</span>}
        </button>

        {videoId && (
          <button
            type="button"
            onClick={() => {
              returnToWatchPlayer();
              if (closeMobileDrawer) setMobileMenuOpen(false);
            }}
            aria-current={appMode === 'watch' ? 'page' : undefined}
            className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
            title="Phòng học Video"
          >
            <Play strokeWidth={1.5} />
            {!collapsed && <span className="truncate">Phòng học Video</span>}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setAppMode('search');
            pushAppUrl({ mode: 'search', q: searchQuery });
            if (closeMobileDrawer) setMobileMenuOpen(false);
          }}
          aria-current={appMode === 'search' ? 'page' : undefined}
          className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
          title="Tìm kiếm"
        >
          <Search strokeWidth={1.5} />
          {!collapsed && <span className="truncate">Tìm kiếm</span>}
        </button>

        <button
          type="button"
          onClick={() => {
            setAppMode('favorites');
            pushAppUrl({ mode: 'favorites' });
            if (closeMobileDrawer) setMobileMenuOpen(false);
          }}
          aria-current={appMode === 'favorites' ? 'page' : undefined}
          className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
          title="Yêu thích"
        >
          <Heart strokeWidth={1.5} />
          {!collapsed && (
            <span className="truncate">
              Yêu thích {favorites.length > 0 ? `(${favorites.length})` : ''}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setAppMode('study');
            pushAppUrl({ mode: 'study' });
            if (closeMobileDrawer) setMobileMenuOpen(false);
          }}
          aria-current={appMode === 'study' ? 'page' : undefined}
          className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
          title={t('navStudy')}
        >
          <GraduationCap strokeWidth={1.5} />
          {!collapsed && (
            <span className="truncate flex items-center gap-1.5">
              <span>{t('navStudy')}</span>
              {studyStats.dueToday > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-[var(--accent)] text-white font-semibold leading-none">
                  {studyStats.dueToday}
                </span>
              )}
            </span>
          )}
        </button>
      </nav>

      <div className="space-y-1 w-full pt-3 border-t border-[var(--border)]">
        {currentUser?.role === 'admin' && (
          <button
            type="button"
            onClick={() => {
              setShowAdminModal(true);
              if (closeMobileDrawer) setMobileMenuOpen(false);
            }}
            className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
            title="Quản trị Admin"
          >
            <Shield strokeWidth={1.5} />
            {!collapsed && <span className="truncate">Quản trị Admin</span>}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setShowAuthModal(true);
            if (closeMobileDrawer) setMobileMenuOpen(false);
          }}
          className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
          title="Tài khoản"
        >
          <UserCheck strokeWidth={1.5} />
          {!collapsed && (
            <div className="text-left min-w-0">
              <div className="truncate">
                {authStatus === 'checking'
                  ? '…'
                  : currentUser
                  ? currentUser.displayName
                  : 'Tài khoản'}
              </div>
              {currentUser && (
                <div className="text-[11px] text-[var(--muted)] truncate">
                  {currentUser.role === 'admin'
                    ? 'Admin'
                    : currentUser.role === 'contributor'
                    ? 'Cộng tác viên Sub'
                    : 'Thành viên'}
                </div>
              )}
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setShowSettings(true);
            if (closeMobileDrawer) setMobileMenuOpen(false);
          }}
          className={`kt-nav-item ${collapsed ? 'justify-center px-0' : ''}`}
          title={t('navSettings')}
        >
          <Settings strokeWidth={1.5} />
          {!collapsed && <span className="truncate">{t('navSettings')}</span>}
        </button>
      </div>
    </>
  );

  return (
    <div className="h-screen flex flex-col bg-[var(--bg)] text-[var(--text)] overflow-hidden">
      {/* Global Status Toast */}
      {statusToast && (
        <div role="status" aria-live="polite" className="kt-toast">
          {statusToast}
        </div>
      )}

      {/* Top Header Bar */}
      <header className="kt-header shrink-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Mở menu điều hướng"
            className="kt-icon-btn kt-icon-btn--ghost md:hidden"
          >
            <Menu className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            aria-label={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            title={sidebarCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            className="kt-icon-btn kt-icon-btn--ghost hidden md:inline-flex"
          >
            {sidebarCollapsed ? (
              <PanelLeft className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <PanelLeftClose className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            onClick={goHome}
            aria-label="Về trang chính KaiwaTube"
            className="inline-flex items-center bg-transparent border-0 p-1 cursor-pointer text-[var(--text)]"
          >
            <KaiwaLogo />
          </button>
        </div>

        {/* Unified Search & URL Omnibox */}
        <form
          onSubmit={handleLoadUrlOrSearch}
          className="order-last md:order-none w-full md:w-auto md:flex-1 md:max-w-[520px] flex items-center h-9 rounded-[8px] border border-[var(--border)] bg-[var(--surface-raised)] focus-within:border-[var(--border-strong)] focus-within:bg-[var(--surface)] transition-colors overflow-hidden"
        >
          <label htmlFor="header-search-input" className="sr-only">
            Tìm video hoặc dán link YouTube
          </label>
          <div className="relative flex-1 min-w-0 flex items-center">
            <Search
              className="w-3.5 h-3.5 text-[var(--muted)] ml-3 shrink-0 pointer-events-none"
              strokeWidth={1.5}
            />
            <input
              id="header-search-input"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Tìm video hoặc dán link YouTube"
              data-testid="header-search-input"
              className="w-full h-9 bg-transparent border-0 px-2.5 pr-8 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
            />
            {urlInput && (
              <button
                type="button"
                onClick={() => setUrlInput('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-7 h-7 rounded-[6px] bg-transparent border-0 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            )}
          </div>
          <button
            type="submit"
            aria-label="Tìm kiếm"
            title="Tìm kiếm"
            data-testid="header-search-submit"
            className="h-9 px-3.5 bg-transparent hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text)] border-0 border-l border-[var(--border)] text-[13px] font-medium cursor-pointer transition-colors shrink-0"
          >
            Tìm
          </button>
        </form>

        {/* Right Header Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {appMode === 'watch' && (
            <label title="Nạp tệp phụ đề .SRT hoặc .VTT" className="kt-btn cursor-pointer">
              <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span className="hidden lg:inline">Nạp .SRT</span>
              <input
                type="file"
                accept=".srt,.vtt"
                onChange={handleUploadSubtitle}
                className="hidden"
              />
            </label>
          )}

          <CustomSelect
            value={uiLang}
            onChange={(val) => setUiLang(val as UiLang)}
            options={UI_LANG_OPTIONS.map((opt) => ({
              value: opt.code,
              shortLabel: opt.short,
              label: `${opt.short} — ${opt.label}`,
            }))}
            size="sm"
            align="right"
            ariaLabel={t('uiLangLabel')}
            title={t('uiLangLabel')}
            testId="ui-lang-select"
          />

          <button
            type="button"
            onClick={() => {
              const next = getNextManualTheme(theme);
              setThemePref(next);
              try {
                localStorage.setItem(THEME_STORAGE_KEY, next);
              } catch {}
            }}
            aria-label={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
            title={theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng'}
            data-testid="theme-toggle-btn"
            className="kt-icon-btn kt-icon-btn--ghost"
          >
            {theme === 'light' ? (
              <Moon className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <Sun className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowAuthModal(true)}
            aria-label={currentUser ? `Tài khoản ${currentUser.displayName}` : 'Đăng nhập'}
            title={currentUser ? currentUser.displayName : 'Đăng nhập'}
            className="kt-btn kt-btn--ghost"
          >
            <UserCheck className="w-4 h-4" strokeWidth={1.5} />
            <span className="hidden sm:inline truncate max-w-[120px]">
              {authStatus === 'checking'
                ? '…'
                : currentUser
                ? currentUser.displayName
                : 'Đăng nhập'}
            </span>
          </button>
        </div>
      </header>

      {/* Body Shell: Sidebar + Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Desktop Collapsible Sidebar (232px expanded) */}
        <aside
          className={`hidden md:flex ${
            sidebarCollapsed ? 'w-[64px] items-center' : 'w-[232px]'
          } bg-[var(--bg)] border-r border-[var(--border)] flex-col justify-between p-3 shrink-0`}
        >
          {renderSidebarNav(sidebarCollapsed, false)}
        </aside>

        {/* Mobile Drawer Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Menu điều hướng"
              className="relative z-10 w-[260px] max-w-[85vw] bg-[var(--surface)] border-r border-[var(--border-strong)] p-4 flex flex-col justify-between gap-4"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
                  <KaiwaLogo />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Đóng menu điều hướng"
                    className="kt-icon-btn kt-icon-btn--ghost w-8 h-8"
                  >
                    <X className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>
                {renderSidebarNav(false, true)}
              </div>
            </aside>
          </div>
        )}

        {/* Workspace Area */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {appMode === 'home' ? (
            <HomeFeedView
              onSelectVideo={(v: YouTubeSearchVideo) => {
                void loadYouTubeVideo(v.videoId, {
                  titleHint: v.title,
                  syncUrl: 'push',
                });
              }}
              onSelectPlaylist={(pl: YouTubeSearchPlaylist) => {
                void loadYouTubePlaylist(pl.listId, { syncUrl: 'push' });
              }}
              onOpenRecent={(item) => {
                if (item.listId) {
                  void loadYouTubePlaylist(item.listId, {
                    videoId: item.videoId,
                    startTime: item.lastTime || 0,
                    syncUrl: 'push',
                  });
                } else {
                  void loadYouTubeVideo(item.videoId, {
                    titleHint: item.title,
                    startTime: item.lastTime || 0,
                    syncUrl: 'push',
                  });
                }
              }}
              recentItems={recentItems}
              onClearRecent={() => {
                setRecentItems([]);
                try {
                  localStorage.removeItem(RECENT_STORAGE_KEY);
                } catch {}
              }}
              favoriteKeys={favoriteKeys}
              onToggleFavorite={handleToggleFavorite}
            />
          ) : appMode === 'search' ? (
            <YouTubeSearchView
              query={searchQuery}
              onQuerySelect={(q) => {
                setUrlInput(q);
                setSearchQuery(q);
                pushAppUrl({ mode: 'search', q });
              }}
              onSelectVideo={(v: YouTubeSearchVideo) => {
                void loadYouTubeVideo(v.videoId, {
                  titleHint: v.title,
                  syncUrl: 'push',
                });
              }}
              onSelectPlaylist={(pl: YouTubeSearchPlaylist) => {
                void loadYouTubePlaylist(pl.listId, { syncUrl: 'push' });
              }}
              favoriteKeys={favoriteKeys}
              onToggleFavorite={handleToggleFavorite}
              onBackHome={goHome}
            />
          ) : appMode === 'favorites' ? (
            <FavoritesView
              currentUser={currentUser}
              favorites={favorites}
              onOpenFavorite={(fav) => {
                if (fav.itemType === 'anime') {
                  void loadSeries(fav.itemId, fav.meta?.lastEp || 1, { syncUrl: 'push' });
                } else if (fav.itemType === 'playlist') {
                  void loadYouTubePlaylist(fav.itemId, {
                    videoId: fav.meta?.lastVideoId,
                    syncUrl: 'push',
                  });
                } else {
                  void loadYouTubeVideo(fav.itemId, {
                    titleHint: fav.title,
                    syncUrl: 'push',
                  });
                }
              }}
              onDeleteFavorite={async (t, id) => {
                await deleteFavorite(t, id);
                setFavorites((prev) =>
                  prev.filter((f) => !(f.itemType === t && f.itemId === id))
                );
              }}
              onOpenAuthModal={() => setShowAuthModal(true)}
              onBackToPlayer={goHome}
            />
          ) : appMode === 'study' ? (
            <StudyHubView
              items={studyItems}
              stats={studyStats}
              apiKey={apiKey}
              geminiModel={geminiModel}
              onSaveItem={handleSaveStudyItem}
              onReviewItem={async (item, rating: ReviewRating) => {
                const { nextFsrs } = scheduleFsrsReview(item.fsrs, rating);
                const nowIso = new Date().toISOString();
                const today = nowIso.slice(0, 10);
                setStudyItems((prev) =>
                  prev.map((x) =>
                    x.itemKey === item.itemKey || x.id === item.id
                      ? { ...x, fsrs: nextFsrs, updatedAt: nowIso }
                      : x
                  )
                );
                setStudyReviewDates((prev) =>
                  prev.includes(today) ? prev : [...prev, today].sort()
                );
                if (currentUser && item.serverId) {
                  try {
                    const updated = await recordStudyReviewApi(item.serverId, {
                      fsrs: nextFsrs,
                      rating,
                    });
                    setStudyItems((prev) =>
                      prev.map((x) =>
                        x.serverId === updated.serverId || x.itemKey === updated.itemKey
                          ? updated
                          : x
                      )
                    );
                  } catch {
                    // Keep local update
                  }
                }
              }}
              onDeleteItem={async (item) => {
                setStudyItems((prev) =>
                  prev.filter(
                    (x) => !(x.itemKey === item.itemKey || x.id === item.id)
                  )
                );
                if (currentUser && item.serverId) {
                  try {
                    await deleteStudyItemApi(item.serverId);
                  } catch {
                    // Ignore
                  }
                }
              }}
              onOpenVideoAt={(vid, sec) => {
                void loadYouTubeVideo(vid, { startTime: sec || 0, syncUrl: 'push' });
              }}
              onOpenSettings={() => setShowSettings(true)}
            />
          ) : appMode === 'not_found' ? (
            <main className="flex-1 overflow-y-auto bg-[var(--bg)] py-12">
              <div className="kt-workspace">
                <div className="kt-empty max-w-md mx-auto">
                  <span className="kt-badge font-mono">404</span>
                  <h1 className="m-0 text-[22px] font-medium text-[var(--text)]">
                    Không tìm thấy trang này
                  </h1>
                  <p className="m-0 text-[13px] text-[var(--muted)]">
                    Đường dẫn bạn truy cập không tồn tại hoặc đã bị thay đổi.
                  </p>
                  <button type="button" onClick={goHome} className="kt-btn kt-btn--primary mt-1">
                    Về trang chủ
                  </button>
                </div>
              </div>
            </main>
          ) : (
            /* Watch Mode: Video + Subtitle + Right Learning Panel */
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-y-auto lg:overflow-hidden">
              {/* Left Main Player Column */}
              <main className="lg:flex-1 flex flex-col p-4 sm:p-5 gap-4 min-w-0 lg:overflow-y-auto">
                <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-[var(--border)]">
                  <div className="min-w-0 flex-1">
                    <h1 className="m-0 text-[18px] sm:text-[20px] font-medium tracking-[-0.015em] truncate text-[var(--text)]">
                      {seriesTitle || 'Đang tải thông tin video…'}
                      {sourceKind === 'anime' && currentEpNum
                        ? ` · Tập ${currentEpNum}`
                        : sourceKind === 'yt_playlist'
                        ? (() => {
                            const cur = playlist.find((p) => p.videoId === videoId);
                            return cur ? ` · ${cur.title}` : '';
                          })()
                        : ''}
                    </h1>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite(currentMediaFavoritePayload)}
                      aria-pressed={isCurrentMediaFavorited}
                      className={`kt-btn kt-btn--sm ${
                        isCurrentMediaFavorited
                          ? 'border-[var(--accent-border)] text-[var(--accent)] bg-[var(--accent-soft)]'
                          : ''
                      }`}
                      title={isCurrentMediaFavorited ? 'Đã lưu Yêu thích' : 'Lưu vào mục Yêu thích'}
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${isCurrentMediaFavorited ? 'fill-current' : ''}`}
                        strokeWidth={1.5}
                      />
                      {isCurrentMediaFavorited ? 'Đã lưu' : 'Yêu thích'}
                    </button>

                    <span
                      ref={timeDisplayRef}
                      className="kt-timecode kt-timecode--surface h-8 px-2.5 text-[12px]"
                    />
                  </div>
                </div>

                {/* Video Player Frame */}
                <div className="w-full aspect-video bg-[#080809] rounded-[12px] overflow-hidden border border-[var(--border)] relative">
                  <div id="youtube-player-element" className="w-full h-full" />
                  {subLoading && (
                    <div
                      data-testid="player-subtitle-gate"
                      className="absolute inset-0 z-10 bg-[#0A0A0B]/95 flex flex-col items-center justify-center gap-3 p-4 text-center text-[#F0F0F2]"
                    >
                      {(mediaThumbnail || videoId) && (
                        <img
                          src={mediaThumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover opacity-20 pointer-events-none"
                        />
                      )}
                      <div className="relative z-10 flex flex-col items-center gap-2.5 max-w-sm">
                        <Loader2 className="w-6 h-6 animate-spin text-[#F0F0F2]" strokeWidth={1.5} />
                        <p className="m-0 text-[14px] font-medium text-[#F0F0F2]" role="status">
                          Đang tải phụ đề…
                        </p>
                        <p className="m-0 text-[12px] text-[#9A9AA2]">
                          Video sẽ bắt đầu ngay khi đồng bộ xong phụ đề để tránh lệch hình và lời thoại.
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Bilingual Subtitle Stage with Kanji Hover & Click */}
                <div
                  onMouseEnter={() => {
                    if (activeCue) handleStageHoverChange(true);
                  }}
                  onMouseLeave={() => {
                    handleStageHoverChange(false);
                  }}
                  onClick={() => {
                    if (activeCue) jumpToCue(activeCue);
                  }}
                  className={`p-4 sm:p-5 bg-[var(--surface)] rounded-[12px] border text-center space-y-2 min-h-[116px] flex flex-col justify-center relative cursor-pointer transition-colors ${
                    activeCue
                      ? 'border-[var(--border-strong)]'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                  title="Bấm vào khung để phát lại từ đầu câu thoại này"
                >
                  {subLoading ? (
                    <div className="flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--muted)]" strokeWidth={1.5} />
                      <span className="text-[13px] text-[var(--muted)]" role="status">
                        Đang đồng bộ phụ đề…
                      </span>
                    </div>
                  ) : activeCue ? (
                    <div className="space-y-2">
                      <div
                        lang="ja"
                        className="kt-jp text-[21px] sm:text-[23px] font-medium text-[var(--text)]"
                      >
                        <InteractiveJapaneseText
                          text={activeCue.ja}
                          apiKey={apiKey}
                          geminiModel={geminiModel}
                          sourceLang={effectiveSourceLang}
                          targetLang={targetLang}
                          showPronunciation={showPronunciation}
                          videoId={videoId || undefined}
                          videoTitle={seriesTitle || undefined}
                          timestampSec={activeCue.start}
                          savedItemKeys={savedStudyKeys}
                          onSaveStudyItem={handleSaveStudyItem}
                          onHoverChange={handleWordHoverChange}
                          onSentenceClick={() => handleAnalyzeCue(activeCue)}
                        />
                      </div>
                      {activeCue.vi && (
                        <div className="text-[15px] text-[var(--text-secondary)] leading-[1.5]">
                          {activeCue.vi}
                        </div>
                      )}
                    </div>
                  ) : subError ? (
                    <div className="kt-notice kt-notice--warn flex items-center justify-center gap-2 text-[13px]">
                      <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                      <span>{subError}</span>
                    </div>
                  ) : (
                    <div className="text-[13px] text-[var(--muted)]">
                      Đoạn nhạc hoặc im lặng · Chờ lời thoại tiếp theo
                    </div>
                  )}
                </div>

                {/* Learning Controls */}
                <div className="flex flex-wrap items-center justify-center gap-2 py-0.5">
                  <button
                    type="button"
                    onClick={() => stepCue(-1)}
                    aria-label="Lùi 1 câu"
                    title="Lùi 1 câu"
                    className="kt-icon-btn"
                  >
                    <SkipBack className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      isPlaying
                        ? playerRef.current?.pauseVideo()
                        : playerRef.current?.playVideo()
                    }
                    aria-label={isPlaying ? 'Tạm dừng video' : 'Phát video'}
                    title={isPlaying ? 'Tạm dừng' : 'Phát'}
                    className="kt-btn kt-btn--primary px-5"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-4 h-4" strokeWidth={1.5} />
                        Tạm dừng
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" strokeWidth={1.5} />
                        Phát
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => stepCue(1)}
                    aria-label="Tiến 1 câu"
                    title="Tiến 1 câu"
                    className="kt-icon-btn"
                  >
                    <SkipForward className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoopCue((v) => !v)}
                    aria-pressed={loopCue}
                    aria-label="Lặp lại câu thoại hiện tại"
                    title="Lặp lại câu này"
                    className={`kt-icon-btn ${loopCue ? 'kt-icon-btn--active' : ''}`}
                  >
                    <Repeat className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  {(activeCue || selectedCue) && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleAnalyzeCue((activeCue || selectedCue)!)}
                        className="kt-btn"
                      >
                        <BookOpen className="w-4 h-4 text-[var(--grammar)]" strokeWidth={1.5} />
                        {t('btnAiExplain')}
                      </button>
                      {(() => {
                        const targetCue = (activeCue || selectedCue)!;
                        const isSaved = savedStudyKeys.has(
                          buildStudyItemKey('sentence', effectiveSourceLang, targetCue.ja)
                        );
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              void handleSaveStudyItem({
                                itemType: 'sentence',
                                sourceLang: effectiveSourceLang,
                                targetLang,
                                front: targetCue.ja,
                                meaning: targetCue.vi?.trim() || targetCue.ja,
                                videoId: videoId || undefined,
                                videoTitle: seriesTitle || undefined,
                                timestampSec: targetCue.start,
                              })
                            }
                            className={`kt-btn ${isSaved ? 'border-[var(--accent-border)] text-[var(--accent)]' : ''}`}
                            title={t('studySaveCard')}
                          >
                            {isSaved ? (
                              <BookmarkCheck className="w-4 h-4" strokeWidth={1.5} />
                            ) : (
                              <Bookmark className="w-4 h-4" strokeWidth={1.5} />
                            )}
                            {isSaved ? t('studySaved') : t('studySaveCard')}
                          </button>
                        );
                      })()}
                    </>
                  )}
                  <CustomSelect
                    value={sourceLangPref}
                    onChange={(val) => {
                      const nextPref = val as SourceLangPreference;
                      setSourceLangPref(nextPref);
                      void reloadSubtitlesForLanguage(nextPref, targetLang);
                    }}
                    options={[
                      {
                        value: 'auto',
                        shortLabel: `${t('langAuto')} (${LEARN_LANGUAGES[detectedSourceLang].shortLabel})`,
                        label: `${t('langAuto')} (${LEARN_LANGUAGES[detectedSourceLang].shortLabel})`,
                      },
                      ...(['ja', 'en', 'ko', 'zh'] as LearnLang[]).map((code) => ({
                        value: code,
                        shortLabel: `${LEARN_LANGUAGES[code].shortLabel} · ${LEARN_LANGUAGES[code].nativeName}`,
                        label: `${LEARN_LANGUAGES[code].shortLabel} · ${LEARN_LANGUAGES[code].nativeName}`,
                      })),
                    ]}
                    size="sm"
                    direction="up"
                    ariaLabel={t('extSourceLang')}
                    title={t('extSourceLang')}
                    testId="watch-source-lang-select"
                  />
                  {(effectiveSourceLang === 'zh' || effectiveSourceLang === 'ko') && (
                    <button
                      type="button"
                      onClick={() => setShowPronunciation((v) => !v)}
                      aria-pressed={showPronunciation}
                      className={`kt-btn kt-btn--sm font-mono ${showPronunciation ? 'border-[var(--text)] text-[var(--text)]' : ''}`}
                      title={t('btnShowPronunciation')}
                    >
                      {effectiveSourceLang === 'zh' ? 'Pinyin' : 'Roman'}: {showPronunciation ? 'ON' : 'OFF'}
                    </button>
                  )}
                </div>
              </main>

              {/* Right Panel: Transcript + Deep Analysis + Episodes/Playlist */}
              <aside className="w-full lg:w-[440px] xl:w-[500px] 2xl:w-[540px] min-h-[420px] lg:min-h-0 border-t lg:border-t-0 lg:border-l border-[var(--border)] bg-[var(--bg)] flex flex-col shrink-0">
                <div className="px-3 bg-[var(--surface)] border-b border-[var(--border)] shrink-0">
                  <div className="kt-tabs border-b-0" role="tablist" aria-label="Bảng học tập">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightTab === 'transcript'}
                      onClick={() => setRightTab('transcript')}
                      className="kt-tab"
                    >
                      <MessageSquareText className="w-4 h-4" strokeWidth={1.5} />
                      Hội thoại ({cues.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightTab === 'analysis'}
                      onClick={() => setRightTab('analysis')}
                      className="kt-tab"
                    >
                      <BookOpen className="w-4 h-4" strokeWidth={1.5} />
                      Phân tích
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rightTab === 'episodes'}
                      onClick={() => setRightTab('episodes')}
                      className="kt-tab"
                    >
                      <ListVideo className="w-4 h-4" strokeWidth={1.5} />
                      {sourceKind === 'yt_playlist' ? 'Playlist' : 'Tập'} ({playlist.length})
                    </button>
                  </div>
                </div>

                {/* Subtitle Control Bar (Only in Transcript Tab) */}
                {rightTab === 'transcript' && (
                  <SubtitleControlBar
                    currentUser={currentUser}
                    activeSourceKind={activeSourceKind}
                    activeTrackId={activeTrackId}
                    hasRawYouTubeSub={rawYouTubeCues.length > 0}
                    communityTracks={communityTracks}
                    personalTracks={personalTracks}
                    sessionTrackTitle={
                      activeSourceKind === 'session_ai'
                        ? sessionAiTrack?.title || null
                        : activeSourceKind === 'session_upload'
                        ? sessionUploadTrack?.title || null
                        : null
                    }
                    aiMergingStatus={aiMergingStatus}
                    editMode={editMode}
                    hasUnsavedEdits={hasUnsavedEdits}
                    onSelectYouTubeCC={() => {
                      applyTrackCues(rawYouTubeCues);
                      setActiveSourceKind('youtube_cc');
                      setActiveTrackId(null);
                      setEditMode(false);
                      setHasUnsavedEdits(false);
                    }}
                    onSelectCommunityTrack={(tr) => {
                      applyTrackCues(tr.cues);
                      setActiveSourceKind('community');
                      setActiveTrackId(tr.id);
                      setEditMode(false);
                      setHasUnsavedEdits(false);
                    }}
                    onSelectPersonalTrack={(tr) => {
                      applyTrackCues(tr.cues);
                      setActiveSourceKind('user_saved');
                      setActiveTrackId(tr.id);
                      setEditMode(false);
                      setHasUnsavedEdits(false);
                    }}
                    onSelectSessionTrack={() => {
                      if (sessionAiTrack) {
                        applyTrackCues(sessionAiTrack.cues);
                        setActiveSourceKind('session_ai');
                        setActiveTrackId(null);
                      } else if (sessionUploadTrack) {
                        applyTrackCues(sessionUploadTrack.cues);
                        setActiveSourceKind('session_upload');
                        setActiveTrackId(null);
                      }
                    }}
                    onRunAiMerge={() => void handleRunAiMerge()}
                    onPublishCommunity={async (title) => {
                      const sourceType =
                        activeSourceKind === 'session_upload' ||
                        personalTracks.find((t) => t.id === activeTrackId)?.sourceType ===
                          'uploaded'
                          ? 'uploaded'
                          : 'ai_merged';
                      const published = await publishCommunitySubtitle({
                        videoId,
                        title,
                        sourceType,
                        cues,
                      });
                      await refreshSavedTracks(videoId);
                      setActiveSourceKind('community');
                      setActiveTrackId(published.id);
                      setHasUnsavedEdits(false);
                      showToast(`Đã công khai "${title}" cho toàn cộng đồng.`);
                    }}
                    onDeleteCommunityTrack={async (id) => {
                      await deleteCommunitySubtitle(id);
                      await refreshSavedTracks(videoId);
                      setCues(rawYouTubeCues);
                      cuesRef.current = rawYouTubeCues;
                      setActiveSourceKind('youtube_cc');
                      setActiveTrackId(null);
                      showToast('Đã xóa bản phụ đề cộng đồng.');
                    }}
                    onDeletePersonalTrack={async (id) => {
                      await deletePersonalSubtitle(id);
                      await refreshSavedTracks(videoId);
                      setCues(rawYouTubeCues);
                      cuesRef.current = rawYouTubeCues;
                      setActiveSourceKind('youtube_cc');
                      setActiveTrackId(null);
                      showToast('Đã xóa bản phụ đề cá nhân.');
                    }}
                    onReportCommunityTrack={async (id, reason) => {
                      await reportCommunitySubtitle(id, reason);
                      showToast('Báo cáo của bạn đã được gửi tới Admin.');
                    }}
                    onToggleEditMode={() => setEditMode((v) => !v)}
                    onSaveEdits={handleSaveInlineEdits}
                  />
                )}

                <div
                  ref={transcriptListRef}
                  onWheel={() => {
                    if (rightTab !== 'transcript') return;
                    isUserScrollingRef.current = true;
                    clearTimeout(userScrollTimeoutRef.current);
                    userScrollTimeoutRef.current = setTimeout(() => {
                      isUserScrollingRef.current = false;
                    }, 3000);
                  }}
                  onTouchMove={() => {
                    if (rightTab !== 'transcript') return;
                    isUserScrollingRef.current = true;
                    clearTimeout(userScrollTimeoutRef.current);
                    userScrollTimeoutRef.current = setTimeout(() => {
                      isUserScrollingRef.current = false;
                    }, 3000);
                  }}
                  className="relative flex-1 overflow-y-auto p-3.5 space-y-2.5"
                >
                  {/* Tab 1: Transcript */}
                  {rightTab === 'transcript' &&
                    (subLoading && cues.length === 0 ? (
                      <div className="space-y-2.5" role="status" aria-label="Đang tải danh sách lời thoại">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-[10px] bg-[var(--surface)] border border-[var(--border)] space-y-2"
                          >
                            <div className="h-4 w-12 rounded-[6px] kt-skeleton" />
                            <div className="h-4 w-11/12 rounded-[4px] kt-skeleton" />
                            <div className="h-3 w-8/12 rounded-[4px] kt-skeleton" />
                          </div>
                        ))}
                      </div>
                    ) : cues.length === 0 ? (
                      <div className="kt-empty py-10">
                        <p className="m-0 text-[13px]">Chưa có dòng phụ đề nào cho video này.</p>
                      </div>
                    ) : (
                      cues.map((cue, cueIdx) => (
                        <TranscriptCueCard
                          key={cue.id}
                          cue={cue}
                          cueIdx={cueIdx}
                          isActive={activeCue?.id === cue.id}
                          editMode={editMode}
                          canMergeBelow={cueIdx < cues.length - 1}
                          apiKey={apiKey}
                          geminiModel={geminiModel}
                          sourceLang={effectiveSourceLang}
                          targetLang={targetLang}
                          videoId={videoId || undefined}
                          videoTitle={seriesTitle || undefined}
                          savedItemKeys={savedStudyKeys}
                          onSaveStudyItem={handleSaveStudyItem}
                          onWordHoverChange={handleWordHoverChange}
                          onJumpToCue={handleTranscriptJump}
                          onAnalyzeCue={handleTranscriptAnalyze}
                          onMergeBelow={handleTranscriptMergeBelow}
                          onDeleteLine={handleTranscriptDeleteLine}
                          onUpdateField={handleTranscriptUpdateField}
                        />
                      ))
                    ))}

                  {/* Tab 2: Deep Analysis */}
                  {rightTab === 'analysis' && (
                    <AnalysisTabPanel
                      geminiModel={geminiModel}
                      apiKey={apiKey}
                      sourceLang={effectiveSourceLang}
                      targetLang={targetLang}
                      videoId={videoId || undefined}
                      videoTitle={seriesTitle || undefined}
                      savedItemKeys={savedStudyKeys}
                      onSaveStudyItem={handleSaveStudyItem}
                      analyzing={analyzing}
                      analysisError={analysisError}
                      analysis={analysis}
                      onOpenSettings={() => setShowSettings(true)}
                      onRetry={() => {
                        const target = selectedCue || activeCue;
                        if (target) void analyzeCueRef.current(target);
                      }}
                    />
                  )}

                  {/* Tab 3: Episodes / YouTube Playlist Items */}
                  {rightTab === 'episodes' &&
                    (playlist.length === 0 ? (
                      <div className="kt-empty py-10">
                        <p className="m-0 text-[13px]">
                          Video đơn lẻ này không thuộc danh sách phát nhiều tập.
                        </p>
                      </div>
                    ) : (
                      playlist.map((item) => {
                        const isCurrentItem =
                          sourceKind === 'yt_playlist'
                            ? item.videoId === videoId
                            : currentEpNum === item.ep_number;

                        return (
                          <button
                            type="button"
                            key={`${item.ep_number}-${item.videoId}`}
                            onClick={() => {
                              if (sourceKind === 'yt_playlist' && currentPlaylistId) {
                                setCurrentEpNum(item.ep_number);
                                void loadYouTubeVideo(item.videoId, {
                                  playlistId: currentPlaylistId,
                                  titleHint: seriesTitle,
                                  syncUrl: 'push',
                                  preservePlaylist: true,
                                });
                              } else {
                                void loadSeries(currentSlug, item.ep_number, { syncUrl: 'push' });
                              }
                            }}
                            className={`w-full text-left flex items-center gap-3 p-2.5 rounded-[10px] border cursor-pointer transition-colors ${
                              isCurrentItem
                                ? 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                                : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-raised)]'
                            }`}
                          >
                            <img
                              src={item.thumbnail}
                              alt={item.title}
                              className="w-20 h-12 rounded-[6px] object-cover shrink-0 border border-[var(--border)]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] font-medium text-[var(--text)] line-clamp-2 leading-[1.35]">
                                {item.title}
                              </div>
                              <div className="text-[11px] text-[var(--muted)] mt-1 flex items-center gap-2">
                                {item.duration && (
                                  <span className="kt-timecode kt-timecode--surface">
                                    {item.duration}
                                  </span>
                                )}
                                <span className="truncate">
                                  {sourceKind === 'yt_playlist'
                                    ? item.author || 'YouTube'
                                    : currentSlug}
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })
                    ))}
                </div>
              </aside>
            </div>
          )}
        </div>
      </div>

      {/* Modals */}
      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        apiKey={apiKey}
        geminiModel={geminiModel}
        aiContextTranslate={aiContextTranslate}
        onSave={(nextKey, nextModel, nextContextTranslate) => {
          setApiKey(nextKey);
          setGeminiModel(nextModel);
          setAiContextTranslate(nextContextTranslate);
          localStorage.setItem('nihongo_gemini_key', nextKey);
          localStorage.setItem('nihongo_gemini_model', nextModel);
          localStorage.setItem('kaiwatube_ai_context_translate', nextContextTranslate ? '1' : '0');
        }}
      />

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        currentUser={currentUser}
        onAuthSuccess={(user) => {
          setCurrentUser(user);
          setAuthStatus('authenticated');
          void fetchFavorites().then(setFavorites).catch(() => {});
          const localStudy = loadLocalStudyData();
          void (localStudy.items.length > 0
            ? syncGuestStudyItemsApi(localStudy.items)
            : fetchStudyDataApi()
          )
            .then((synced) => {
              setStudyItems(synced.items);
              setStudyReviewDates((prev) =>
                Array.from(new Set([...prev, ...synced.reviewDates])).sort()
              );
            })
            .catch(() => {});
          showToast(`Chào mừng ${user.displayName}!`);
        }}
        onLogout={() => {
          setAuthToken('');
          setCurrentUser(null);
          setAuthStatus('unauthenticated');
          setFavorites([]);
          setPersonalTracks([]);
          showToast('Đã đăng xuất.');
          void logoutAccount();
        }}
      />

      <AdminPanelModal
        isOpen={showAdminModal}
        onClose={() => setShowAdminModal(false)}
        currentUser={currentUser}
        onOpenVideoId={(vid) => {
          void loadYouTubeVideo(vid, { syncUrl: 'push' });
        }}
        onCommunityChanged={() => {
          if (videoId) void refreshSavedTracks(videoId);
        }}
      />
    </div>
  );
}

export default App;
