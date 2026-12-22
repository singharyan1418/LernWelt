import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { DesktopSidebar, Navbar } from './components/navbar/Navbar';
import { RoomsDirectory } from './components/rooms/RoomsDirectory';
import { LoginInterface } from './components/auth/LoginInterface';
import { BookLessonModal, type TeacherPaymentRequestAction } from './components/teachers/PersonalTeachersColumn';
import { fetchWithTimeout } from './utils/fetchWithTimeout';
import { markDashboardUsable, markFirstScreenVisible } from './utils/webVitals';
import {
  AppNotification,
  PartnerConnectionRequest,
  aggregateAllNotifications,
  countUnreadNotifications,
  INITIAL_PARTNER_REQUESTS
} from './services/notificationService';
import { realtimePresence, IncomingCallEvent, OnlineUser } from './services/realtimePresence';

const WebRTCRoom = lazy(() =>
  import('./components/video/WebRTCRoom').then((m) => ({ default: m.WebRTCRoom }))
);
const LanguageLab = lazy(() =>
  import('./components/practice/LanguageLab').then((m) => ({ default: m.LanguageLab }))
);
const VocabularyDeck = lazy(() =>
  import('./components/vocabulary/VocabularyDeck').then((m) => ({ default: m.VocabularyDeck }))
);
const EventCalendarView = lazy(() =>
  import('./components/calendar/EventCalendarView').then((m) => ({ default: m.EventCalendarView }))
);
const ProfileView = lazy(() =>
  import('./components/profile/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const LanguageOnboardingModal = lazy(() =>
  import('./components/onboarding/LanguageOnboardingModal').then((m) => ({ default: m.LanguageOnboardingModal }))
);
const StreakModal = lazy(() =>
  import('./components/streak/StreakModal').then((m) => ({ default: m.StreakModal }))
);
const PersonalTeachersView = lazy(() =>
  import('./components/teachers/PersonalTeachersView').then((m) => ({ default: m.PersonalTeachersView }))
);
const TeacherPaymentModal = lazy(() =>
  import('./components/teachers/TeacherPaymentModal').then((m) => ({ default: m.TeacherPaymentModal }))
);
const AICoachView = lazy(() =>
  import('./components/ai/AICoachView').then((m) => ({ default: m.AICoachView }))
);
const VerifiedRandomConnect = lazy(() =>
  import('./components/random/VerifiedRandomConnect').then((m) => ({ default: m.VerifiedRandomConnect }))
);
const GmailWorkspaceView = lazy(() =>
  import('./components/gmail/GmailWorkspaceView').then((m) => ({ default: m.GmailWorkspaceView }))
);
const GoogleTasksView = lazy(() =>
  import('./components/tasks/GoogleTasksView').then((m) => ({ default: m.GoogleTasksView }))
);
const IncomingCallModal = lazy(() =>
  import('./components/video/IncomingCallModal').then((m) => ({ default: m.IncomingCallModal }))
);
const NotificationDrawer = lazy(() =>
  import('./components/notifications/NotificationDrawer').then((m) => ({ default: m.NotificationDrawer }))
);

function ViewFallback() {
  return (
    <div
      className="flex items-center justify-center w-full py-20 text-slate-500 dark:text-[#9BA6B2]"
      role="status"
      aria-live="polite"
    >
      <div className="w-6 h-6 rounded-full border-2 border-[#6485F5]/30 border-t-[#6485F5] animate-spin" />
    </div>
  );
}
import { initializeRealUserStreak, performDailyCheckIn, recordDrillCompletion } from './services/streakService';
import {
  PersistedLearningStats,
  accumulateRealPracticeSeconds,
  applyRealCorrectionEvent,
  buildPersistedStatsSnapshot,
  computeCorrectionCountFromAnalysis,
  computeCorrectionCountFromPronunciation,
  isActivePracticeContext,
  sanitizeToRealStatsProfile,
  sanitizeVocabularyDeck
} from './services/learningStatsService';
import {
  filterDirectoryVisibleRooms,
  findRoomByCode,
  generateUniqueRoomCode,
  isDirectoryVisibleRoom,
  resolveRoomFromId
} from './services/roomSessionUtils';
import {
  TeacherApplicationInput,
  TeacherApplicationSubmitResult,
  buildTeacherClassroomRoom,
  mergePersonalTeachers,
  mergeTeacherBookings,
  provisionUniversalUserProfile
} from './services/personalTeacherService';
import {
  extractTeacherIdFromRoomId,
  formatTeacherPassDate,
  getTeacherMonthlyPriceInr,
  hasActiveAccessForTeacher,
  isTeacherClassroomRoomId,
  normalizeTeacherAccessPassList,
  readStoredTeacherAccessPasses,
  saveStoredTeacherAccessPass,
  saveStoredTeacherAccessPasses
} from './services/teacherAccessService';
import { INITIAL_PERSONAL_TEACHERS } from './data/teacherData';
import {
  ActiveTab,
  CalendarEvent,
  CEFRLevel,
  CorrectionResult,
  LanguageInfo,
  LanguageRoom,
  PersonalTeacher,
  PracticeDrill,
  PronunciationResult,
  TeacherAccessPass,
  TeacherLessonBooking,
  UserProfile,
  VocabularyWord
} from './types';
import {
  INITIAL_USER_PROFILE,
  LANGUAGE_ROOMS,
  SUPPORTED_LANGUAGES
} from './data/mockData';
import {
  getStoredCalendarEvents,
  saveStoredCalendarEvents
} from './data/calendarEventsData';
import {
  BrowserNotificationPermissionState,
  dispatchBrowserEventNotification,
  findDueTenMinuteEvents,
  getBrowserNotificationPermission,
  isTeacherBookingCalendarEventId,
  persistDismissedBookingCalendarIds,
  persistTriggeredEventAlertKeys,
  readDismissedBookingCalendarIds,
  readTriggeredEventAlertKeys,
  syncCalendarEventsWithTeacherBookings
} from './services/eventReminderService';
import {
  getStoredNativeLanguage,
  localizeLanguageName,
  normalizeNativeLanguage,
  persistStoredNativeLanguage,
  t
} from './services/uiLocalization';
import {
  AppTheme,
  applyThemeToDocument,
  readStoredTheme,
  setAndApplyTheme
} from './services/themeService';
import {
  persistAudioNotificationsEnabled,
  playIncomingCallRingtone,
  playIncomingMessageChime,
  readStoredAudioNotificationsEnabled
} from './services/audioNotificationService';
import {
  Sparkles,
  Lock
} from 'lucide-react';

const VERIFIED_SESSION_STORAGE_KEY = 'lernwelt_verified_session_v2';
const SELECTED_LANG_STORAGE_KEY = 'lernwelt_selected_language_code';
const REAL_STATS_MIGRATED_KEY = 'lernwelt_real_stats_v1';
const SEEN_CORRECTIONS_STORAGE_KEY = 'lernwelt_seen_correction_ids';
const REAL_STREAK_STORAGE_KEY = 'lernwelt_real_streak';

function readInitialRealVocabulary(): VocabularyWord[] {
  try {
    const alreadyMigrated = Boolean(localStorage.getItem(REAL_STATS_MIGRATED_KEY));
    const savedVocab = localStorage.getItem('lernwelt_vocab_deck');
    if (savedVocab) {
      return sanitizeVocabularyDeck(JSON.parse(savedVocab), alreadyMigrated);
    }
  } catch {}
  return [];
}

function resolveInitialLanguage(profile: UserProfile): LanguageInfo {
  try {
    const savedCode = localStorage.getItem(SELECTED_LANG_STORAGE_KEY);
    if (savedCode) {
      const matchedByCode = SUPPORTED_LANGUAGES.find((l) => l.code === savedCode);
      if (matchedByCode) return matchedByCode;
    }
  } catch {}

  const firstTargetName = profile.targetLanguages?.[0]?.language;
  if (firstTargetName) {
    const matchedByName = SUPPORTED_LANGUAGES.find(
      (l) => l.name.toLowerCase() === firstTargetName.toLowerCase()
    );
    if (matchedByName) return matchedByName;
  }

  return SUPPORTED_LANGUAGES[1] || SUPPORTED_LANGUAGES[0];
}

const VALID_TABS: ActiveTab[] = [
  'chat-room',
  'random-connect',
  'ai-coach',
  'teachers',
  'ai-drills',
  'grammar-lab',
  'language-lab',
  'vocab-deck',
  'events-calendar',
  'events-games',
  'gmail',
  'tasks',
  'profile'
];

export default function App() {
  const initialSearch = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialRoomParam = initialSearch?.get('room') || null;
  const initialTabParam = initialSearch?.get('tab') as ActiveTab | null;
  const isAutostart = initialSearch?.get('autostart') === '1';

  const [invitedRoomId, setInvitedRoomId] = useState<string | null>(initialRoomParam);
  const [autoStartMediaMode, setAutoStartMediaMode] = useState<'video-and-audio' | 'audio-only' | undefined>(undefined);
  const [theme, setTheme] = useState<AppTheme>(() => readStoredTheme());
  const [audioNotificationsEnabled, setAudioNotificationsEnabled] = useState<boolean>(() =>
    readStoredAudioNotificationsEnabled()
  );

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const handleChangeTheme = (nextTheme: AppTheme) => {
    const applied = setAndApplyTheme(nextTheme);
    setTheme(applied);
  };

  const handleChangeAudioNotifications = (nextEnabled: boolean) => {
    const persisted = persistAudioNotificationsEnabled(nextEnabled);
    setAudioNotificationsEnabled(persisted);
  };

  // Hydrate verified session from localStorage (or provision verified session when ?autostart=1 is explicitly passed)
  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    const initialVocab = readInitialRealVocabulary();
    const storedNative = getStoredNativeLanguage();
    try {
      const savedVerifiedRaw = localStorage.getItem(VERIFIED_SESSION_STORAGE_KEY);
      if (savedVerifiedRaw) {
        const parsed = JSON.parse(savedVerifiedRaw);
        if (parsed && parsed.user && parsed.user.isVerified && parsed.user.verifiedId) {
          const restoredUser = parsed.user as UserProfile;
          const resolvedNative = storedNative || normalizeNativeLanguage(restoredUser.nativeLanguage);
          persistStoredNativeLanguage(resolvedNative);
          return sanitizeToRealStatsProfile(
            { ...restoredUser, nativeLanguage: resolvedNative },
            initialVocab
          );
        }
      }
    } catch {}

    const base = provisionUniversalUserProfile(
      null,
      initialSearch?.get('name') || null,
      INITIAL_USER_PROFILE
    );
    const resolvedNative = storedNative || normalizeNativeLanguage(base.nativeLanguage);
    persistStoredNativeLanguage(resolvedNative);

    if (isAutostart) {
      const suffix = base.id.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'AUTO01';
      return sanitizeToRealStatsProfile(
        {
          ...base,
          nativeLanguage: resolvedNative,
          isVerified: true,
          verifiedId: `LW-ID-${suffix}`,
          verifiedAt: Date.now()
        },
        initialVocab
      );
    }

    return sanitizeToRealStatsProfile(
      {
        ...base,
        nativeLanguage: resolvedNative,
        isVerified: false,
        verifiedId: undefined
      },
      initialVocab
    );
  });

  const [authSessionToken, setAuthSessionToken] = useState<string | null>(null);

  // Require Login / Verified Profile before entering the app (honoring ?autostart=1)
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    if (isAutostart) return true;
    try {
      const savedVerifiedRaw = localStorage.getItem(VERIFIED_SESSION_STORAGE_KEY);
      if (savedVerifiedRaw) {
        const parsed = JSON.parse(savedVerifiedRaw);
        return Boolean(parsed?.user?.isVerified && parsed?.user?.verifiedId);
      }
    } catch {}
    return false;
  });

  const initialRoomTeacherId =
    initialRoomParam && isTeacherClassroomRoomId(initialRoomParam)
      ? extractTeacherIdFromRoomId(
          initialRoomParam,
          INITIAL_PERSONAL_TEACHERS.map((t) => t.id)
        )
      : null;

  const [teacherAccessPasses, setTeacherAccessPasses] = useState<TeacherAccessPass[]>(() =>
    readStoredTeacherAccessPasses(userProfile.id)
  );
  const [isTeacherPaymentModalOpen, setIsTeacherPaymentModalOpen] = useState<boolean>(() => {
    if (!initialRoomParam || !isTeacherClassroomRoomId(initialRoomParam)) return false;
    return !hasActiveAccessForTeacher(
      readStoredTeacherAccessPasses(userProfile.id),
      initialRoomTeacherId
    );
  });
  const [pendingTeacherAction, setPendingTeacherAction] = useState<
    | { type: 'enter-room'; teacher?: PersonalTeacher; roomId?: string }
    | { type: 'book-lesson'; teacher?: PersonalTeacher }
    | { type: 'join-calendar-room'; roomId: string; event?: CalendarEvent; teacher?: PersonalTeacher }
    | { type: 'unlock-only'; teacher?: PersonalTeacher }
    | null
  >(() => {
    if (!initialRoomParam || !isTeacherClassroomRoomId(initialRoomParam)) return null;
    if (
      hasActiveAccessForTeacher(
        readStoredTeacherAccessPasses(userProfile.id),
        initialRoomTeacherId
      )
    ) {
      return null;
    }
    const matchedTeacher = initialRoomTeacherId
      ? INITIAL_PERSONAL_TEACHERS.find((t) => t.id === initialRoomTeacherId)
      : undefined;
    return {
      type: 'enter-room',
      roomId: initialRoomParam,
      teacher: matchedTeacher
    };
  });
  const [postPaymentBookingTeacher, setPostPaymentBookingTeacher] = useState<PersonalTeacher | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (initialRoomParam) {
      if (
        isTeacherClassroomRoomId(initialRoomParam) &&
        !hasActiveAccessForTeacher(
          readStoredTeacherAccessPasses(userProfile.id),
          initialRoomTeacherId
        )
      ) {
        return 'teachers';
      }
      return 'chat-room';
    }
    if (initialTabParam && VALID_TABS.includes(initialTabParam)) {
      return initialTabParam;
    }
    return 'chat-room';
  });
  const [roomsList, setRoomsList] = useState<LanguageRoom[]>(LANGUAGE_ROOMS);
  const [personalTeachers, setPersonalTeachers] = useState<PersonalTeacher[]>(INITIAL_PERSONAL_TEACHERS);
  const [teacherBookings, setTeacherBookings] = useState<TeacherLessonBooking[]>(() => {
    try {
      const saved = localStorage.getItem('lernwelt_teacher_bookings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    const defaultBooking: TeacherLessonBooking = {
      id: 'booking_sample_01',
      teacherId: 'teacher_de_hannah',
      teacherName: 'Dr. Hannah Lindner',
      teacherAvatar: '',
      languageCode: 'de',
      languageName: 'German',
      flag: '🇩🇪',
      studentId: 'user_alex_mercer',
      studentName: 'Alex Mercer',
      slotLabel: 'Today · 19:30',
      learningGoal: 'Conversational Fluency & Case Systems',
      focusArea: 'Grammar & Writing',
      roomId: 'teacher-room-teacher_de_hannah-booking_sample_01',
      status: 'confirmed',
      createdAt: Date.now() - 1000 * 60 * 60 * 2
    };
    return [defaultBooking];
  });
  const [dismissedBookingCalendarIds, setDismissedBookingCalendarIds] = useState<string[]>(() =>
    readDismissedBookingCalendarIds()
  );
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>(() =>
    syncCalendarEventsWithTeacherBookings(
      getStoredCalendarEvents(),
      teacherBookings,
      readDismissedBookingCalendarIds()
    )
  );
  const [browserNotificationPermission, setBrowserNotificationPermission] =
    useState<BrowserNotificationPermissionState>(() => getBrowserNotificationPermission());
  const triggered10mAlertKeysRef = useRef<Set<string>>(readTriggeredEventAlertKeys());
  const [alertCheckTick, setAlertCheckTick] = useState<number>(0);
  const [isNotificationDrawerOpen, setIsNotificationDrawerOpen] = useState<boolean>(false);
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(() => new Set());
  const [dismissedNotificationIds, setDismissedNotificationIds] = useState<Set<string>>(() => new Set());
  const [partnerRequests, setPartnerRequests] = useState<PartnerConnectionRequest[]>(() => {
    try {
      const saved = localStorage.getItem('lernwelt_partner_requests');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_PARTNER_REQUESTS;
  });
  const [selectedLanguage, setSelectedLanguage] = useState<LanguageInfo>(() =>
    resolveInitialLanguage(userProfile)
  );
  const [currentRoom, setCurrentRoom] = useState<LanguageRoom>(() => {
    const initialLang = resolveInitialLanguage(userProfile);
    if (
      initialRoomParam &&
      (!isTeacherClassroomRoomId(initialRoomParam) ||
        hasActiveAccessForTeacher(
          readStoredTeacherAccessPasses(userProfile.id),
          initialRoomTeacherId
        ))
    ) {
      return resolveRoomFromId(initialRoomParam, LANGUAGE_ROOMS, initialLang);
    }
    return LANGUAGE_ROOMS.find((r) => r.languageCode === initialLang.code) || LANGUAGE_ROOMS[0];
  });
  const [isInsideRoom, setIsInsideRoom] = useState<boolean>(() => {
    if (!initialRoomParam) return false;
    if (isTeacherClassroomRoomId(initialRoomParam)) {
      return hasActiveAccessForTeacher(
        readStoredTeacherAccessPasses(userProfile.id),
        initialRoomTeacherId
      );
    }
    return true;
  });
  const [isRandomMatchActive, setIsRandomMatchActive] = useState<boolean>(false);
  const [vocabulary, setVocabulary] = useState<VocabularyWord[]>(() => readInitialRealVocabulary());
  const seenCorrectionIdsRef = useRef<Set<string>>(
    (() => {
      try {
        const raw = localStorage.getItem(SEEN_CORRECTIONS_STORAGE_KEY);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr)) return new Set(arr.map(String));
        }
      } catch {}
      return new Set<string>();
    })()
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [initialChatOpen, setInitialChatOpen] = useState<boolean>(false);
  const [isStreakModalOpen, setIsStreakModalOpen] = useState<boolean>(false);
  const [labSubTab, setLabSubTab] = useState<'analyzer' | 'practice-drills' | 'pronunciation-trainer'>('analyzer');
  const [incomingCall, setIncomingCall] = useState<IncomingCallEvent | null>(null);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);

  useEffect(() => {
    if (!incomingCall || !audioNotificationsEnabled) return;
    return playIncomingCallRingtone({ enabled: true });
  }, [incomingCall, audioNotificationsEnabled]);

  const latestUserProfileRef = useRef<UserProfile>(userProfile);
  latestUserProfileRef.current = userProfile;
  const latestVocabularyRef = useRef<VocabularyWord[]>(vocabulary);
  latestVocabularyRef.current = vocabulary;
  const latestAudioNotifEnabledRef = useRef<boolean>(audioNotificationsEnabled);
  latestAudioNotifEnabledRef.current = audioNotificationsEnabled;

  // Keep html[lang] and native language key synced whenever nativeLanguage updates
  useEffect(() => {
    persistStoredNativeLanguage(userProfile.nativeLanguage);
  }, [userProfile.nativeLanguage]);

  // Keep wordsLearned strictly matched to real Vocabulary Bank length
  useEffect(() => {
    setUserProfile((prev) =>
      prev.wordsLearned === vocabulary.length
        ? prev
        : { ...prev, wordsLearned: vocabulary.length, statsSource: 'real' }
    );
  }, [vocabulary.length]);

  // Persist Vocabulary Deck, real stats flag, and Teacher Bookings locally
  useEffect(() => {
    try {
      localStorage.setItem(REAL_STATS_MIGRATED_KEY, '1');
      localStorage.setItem('lernwelt_vocab_deck', JSON.stringify(vocabulary));
    } catch {}
  }, [vocabulary]);

  // Persist authentic userProfile & streak locally whenever stats or profile fields change
  useEffect(() => {
    if (!isLoggedIn) return;
    try {
      localStorage.setItem(REAL_STATS_MIGRATED_KEY, '1');
      localStorage.setItem('lernwelt_user', JSON.stringify(userProfile));
      if (userProfile.streak) {
        localStorage.setItem(REAL_STREAK_STORAGE_KEY, JSON.stringify(userProfile.streak));
      }
      if (userProfile.isVerified && userProfile.verifiedId) {
        localStorage.setItem(
          VERIFIED_SESSION_STORAGE_KEY,
          JSON.stringify({
            user: userProfile
          })
        );
      }
    } catch {}
  }, [isLoggedIn, userProfile]);

  // Real-time wall-clock Practice Timer: accrues seconds ONLY while inside active learning surfaces
  const practiceLastTickRef = useRef<number | null>(null);
  const practiceCarryMsRef = useRef<number>(0);

  const isPracticingNow =
    isLoggedIn &&
    isActivePracticeContext({
      activeTab,
      isInsideRoom,
      isRandomMatchActive
    });

  useEffect(() => {
    if (!isPracticingNow) {
      practiceLastTickRef.current = null;
      return;
    }

    const isPageVisible = () =>
      typeof document === 'undefined' || document.visibilityState === 'visible';

    if (isPageVisible()) {
      practiceLastTickRef.current = Date.now();
    } else {
      practiceLastTickRef.current = null;
    }

    const flushElapsedPractice = () => {
      if (practiceLastTickRef.current === null) return;
      const now = Date.now();
      const elapsedMs = Math.max(0, now - practiceLastTickRef.current) + practiceCarryMsRef.current;
      const wholeSeconds = Math.floor(elapsedMs / 1000);
      practiceCarryMsRef.current = elapsedMs % 1000;
      practiceLastTickRef.current = now;

      if (wholeSeconds > 0) {
        setUserProfile((prev) => accumulateRealPracticeSeconds(prev, wholeSeconds));
      }
    };

    const handleVisibilityChange = () => {
      if (isPageVisible()) {
        practiceLastTickRef.current = Date.now();
      } else {
        flushElapsedPractice();
        practiceLastTickRef.current = null;
      }
    };

    const interval = setInterval(() => {
      if (isPageVisible()) {
        flushElapsedPractice();
      }
    }, 2000);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      flushElapsedPractice();
      practiceLastTickRef.current = null;
    };
  }, [isPracticingNow]);

  useEffect(() => {
    try {
      localStorage.setItem('lernwelt_teacher_bookings', JSON.stringify(teacherBookings));
    } catch {}
  }, [teacherBookings]);

  useEffect(() => {
    setCalendarEvents((prev) => {
      const synced = syncCalendarEventsWithTeacherBookings(
        prev,
        teacherBookings,
        dismissedBookingCalendarIds
      );
      saveStoredCalendarEvents(synced);
      return synced;
    });
  }, [teacherBookings, dismissedBookingCalendarIds]);

  useEffect(() => {
    try {
      localStorage.setItem('lernwelt_partner_requests', JSON.stringify(partnerRequests));
    } catch {}
  }, [partnerRequests]);

  const notifications = React.useMemo(() => {
    void alertCheckTick;
    return aggregateAllNotifications(
      teacherBookings,
      personalTeachers,
      vocabulary,
      partnerRequests,
      readNotificationIds,
      dismissedNotificationIds,
      calendarEvents
    );
  }, [teacherBookings, personalTeachers, vocabulary, partnerRequests, readNotificationIds, dismissedNotificationIds, calendarEvents, alertCheckTick]);

  const unreadNotificationCount = React.useMemo(() => {
    return countUnreadNotifications(notifications);
  }, [notifications]);

  // Sync verified session with server auth store & defer cross-device WebSocket presence until browser is idle
  useEffect(() => {
    realtimePresence.setTeacherSyncCallbacks({
      onTeacherCreated: (teacher) => {
        setPersonalTeachers((prev) => mergePersonalTeachers(prev, teacher));
      },
      onBookingUpdated: (booking) => {
        setTeacherBookings((prev) => mergeTeacherBookings(prev, booking));
      }
    });

    const activeUser = latestUserProfileRef.current;
    if (!isLoggedIn || !activeUser) {
      return () => {
        realtimePresence.cleanup();
      };
    }

    const controller = new AbortController();
    let cancelled = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let idleHandle: number | null = null;

    if (activeUser.isVerified && activeUser.verifiedId) {
      fetchWithTimeout(
        '/api/auth/sync-verified-session',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user: activeUser }),
          signal: controller.signal
        },
        8000
      ).catch(() => {});
    }

    const startPresence = () => {
      if (cancelled) return;
      realtimePresence.init(activeUser, (call) => {
        setIncomingCall(call);
      });
    };

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleHandle = (window as Window & {
        requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
      }).requestIdleCallback(startPresence, { timeout: 1200 });
    } else {
      idleTimer = setTimeout(startPresence, 750);
    }

    return () => {
      cancelled = true;
      controller.abort();
      if (idleTimer !== null) clearTimeout(idleTimer);
      if (idleHandle !== null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        (window as Window & { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(idleHandle);
      }
      realtimePresence.cleanup();
    };
  }, [
    isLoggedIn,
    userProfile.id,
    userProfile.verifiedId,
    userProfile.name,
    userProfile.email
  ]);

  // Mark privacy-safe first-screen & post-login dashboard usability timings
  useEffect(() => {
    markFirstScreenVisible();
    if (isLoggedIn) {
      markDashboardUsable();
    }
  }, [isLoggedIn]);

  // Debounced sync of authentic learning stats & vocabulary to backend isolated per Learner ID
  useEffect(() => {
    if (!isLoggedIn || isAutostart || !userProfile.isVerified || (!userProfile.id && !userProfile.email)) return;

    const timer = setTimeout(() => {
      const snapshot = buildPersistedStatsSnapshot(
        latestUserProfileRef.current,
        latestVocabularyRef.current,
        seenCorrectionIdsRef.current
      );
      fetch('/api/auth/stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: latestUserProfileRef.current.id,
          email: latestUserProfileRef.current.email,
          learningStats: snapshot
        })
      }).catch(() => {});
    }, 2000);

    return () => clearTimeout(timer);
  }, [
    isLoggedIn,
    isAutostart,
    userProfile.isVerified,
    userProfile.id,
    userProfile.email,
    userProfile.totalPracticeSeconds,
    userProfile.correctionsReceived,
    userProfile.streak?.streakDays,
    userProfile.streak?.totalXp,
    userProfile.streak?.todayCompleted,
    userProfile.streak?.todayDrillsCompleted,
    userProfile.streak?.featuredRewardId,
    userProfile.streak?.unlockedRewards?.map((r) => `${r.id}:${r.claimed ? 1 : 0}`).join(','),
    vocabulary.length
  ]);

  // Hydrate latest saved profile preferences & real learningStats from server auth store per Learner ID
  useEffect(() => {
    if (!isLoggedIn || isAutostart || (!userProfile?.id && !userProfile?.email)) return;
    const expectedId = userProfile.id;
    const qs = new URLSearchParams();
    if (userProfile.id) qs.set('userId', userProfile.id);
    if (userProfile.email) qs.set('email', userProfile.email);

    const controller = new AbortController();
    fetchWithTimeout(`/api/auth/profile?${qs.toString()}`, { signal: controller.signal }, 8000)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const srv = data?.profile;
        const srvStats = data?.learningStats as PersistedLearningStats | undefined;
        if (!srv) return;
        if (expectedId && srv.userId && srv.userId !== expectedId) return;
        if (latestUserProfileRef.current.id && srv.userId && srv.userId !== latestUserProfileRef.current.id) return;

        let resolvedVocab = latestVocabularyRef.current;
        if (srvStats && srvStats.statsSource === 'real' && Array.isArray(srvStats.vocabulary)) {
          if (resolvedVocab.length === 0 && srvStats.vocabulary.length > 0) {
            resolvedVocab = srvStats.vocabulary;
            setVocabulary(srvStats.vocabulary);
          }
          if (Array.isArray(srvStats.seenCorrectionIds)) {
            srvStats.seenCorrectionIds.forEach((id) => seenCorrectionIdsRef.current.add(id));
          }
        }

        setUserProfile((prev) => {
          if (srv.userId && prev.id && srv.userId !== prev.id) return prev;
          const mergedTargets =
            Array.isArray(srv.targetLanguages) && srv.targetLanguages.length > 0
              ? srv.targetLanguages
              : prev.targetLanguages;
          const useServerStats =
            srvStats &&
            srvStats.statsSource === 'real' &&
            ((srvStats.totalPracticeSeconds || 0) > (prev.totalPracticeSeconds || 0) ||
              (srvStats.correctionsReceived || 0) > (prev.correctionsReceived || 0) ||
              (srvStats.streak?.totalXp || 0) > (prev.streak?.totalXp || 0) ||
              (srvStats.streak?.streakDays || 0) > (prev.streak?.streakDays || 0));

          const resolvedNative = normalizeNativeLanguage(
            srv.nativeLanguage || getStoredNativeLanguage() || prev.nativeLanguage
          );

          const baseNext: UserProfile = {
            ...prev,
            name: srv.name || prev.name,
            nativeLanguage: resolvedNative,
            bio: srv.bio !== undefined ? srv.bio : prev.bio,
            country: srv.country || prev.country,
            timezone: srv.timezone || prev.timezone,
            avatarUrl: srv.avatarUrl || prev.avatarUrl,
            targetLanguages: mergedTargets,
            ...(useServerStats && srvStats
              ? {
                  streak: srvStats.streak,
                  streakDays: srvStats.streak?.streakDays ?? prev.streakDays,
                  totalPracticeSeconds: srvStats.totalPracticeSeconds,
                  totalPracticeMinutes: srvStats.totalPracticeMinutes,
                  correctionsReceived: srvStats.correctionsReceived
                }
              : {})
          };

          const next = sanitizeToRealStatsProfile(baseNext, resolvedVocab);
          try {
            localStorage.setItem('lernwelt_user', JSON.stringify(next));
            if (next.isVerified && next.verifiedId) {
              localStorage.setItem(VERIFIED_SESSION_STORAGE_KEY, JSON.stringify({ user: next }));
            }
          } catch {}
          return next;
        });

        const hasSavedLangCode = Boolean(localStorage.getItem(SELECTED_LANG_STORAGE_KEY));
        if (!hasSavedLangCode && srv.targetLanguageCode) {
          const matchedLang = SUPPORTED_LANGUAGES.find((l) => l.code === srv.targetLanguageCode);
          if (matchedLang) {
            setSelectedLanguage(matchedLang);
            try {
              localStorage.setItem(SELECTED_LANG_STORAGE_KEY, matchedLang.code);
            } catch {}
          }
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isLoggedIn, isAutostart, userProfile.id, userProfile.email]);

  const teachersHydratedRef = useRef(false);
  const teacherAccessHydratedForRef = useRef<string | null>(null);

  const loadPersonalTeachersData = useCallback(() => {
    if (teachersHydratedRef.current) return;
    teachersHydratedRef.current = true;
    fetchWithTimeout('/api/teachers', {}, 8000)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (Array.isArray(data.teachers) && data.teachers.length > 0) {
          setPersonalTeachers((prev) => mergePersonalTeachers(prev, data.teachers));
        }
        if (Array.isArray(data.bookings) && data.bookings.length > 0) {
          setTeacherBookings((prev) => mergeTeacherBookings(prev, data.bookings));
        }
      })
      .catch(() => {
        teachersHydratedRef.current = false;
      });
  }, []);

  const loadTeacherAccessData = useCallback((userId: string, email?: string) => {
    if (!userId) return;
    const cacheKey = `${userId}:${email || ''}`;
    if (teacherAccessHydratedForRef.current === cacheKey) return;
    teacherAccessHydratedForRef.current = cacheKey;

    const qs = new URLSearchParams({
      userId,
      ...(email ? { email } : {})
    });
    fetchWithTimeout(`/api/teachers/access?${qs.toString()}`, {}, 8000)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.passes)) {
          const serverPasses = normalizeTeacherAccessPassList(data.passes);
          saveStoredTeacherAccessPasses(userId, serverPasses);
          setTeacherAccessPasses(serverPasses);
        }
      })
      .catch(() => {
        teacherAccessHydratedForRef.current = null;
      });
  }, []);

  const roomsHydratedRef = useRef(false);

  // Sync public directory rooms ("Create Room") only when authenticated or resolving a ?room= deep link
  useEffect(() => {
    if (!isLoggedIn && !initialRoomParam) return;
    if (roomsHydratedRef.current) return;
    roomsHydratedRef.current = true;

    const controller = new AbortController();
    fetchWithTimeout('/api/rooms', { signal: controller.signal }, 8000)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        if (Array.isArray(data.rooms) && data.rooms.length > 0) {
          const directoryRooms = filterDirectoryVisibleRooms(data.rooms);
          if (directoryRooms.length > 0) {
            setRoomsList((prev) => {
              const existingIds = new Set(prev.map((r) => r.id));
              const newRooms = directoryRooms.filter((r) => !existingIds.has(r.id));
              // Append custom rooms so initial above-the-fold cards never shift (prevents CLS)
              return newRooms.length > 0 ? [...prev, ...newRooms] : prev;
            });
          }
          if (initialRoomParam) {
            const matchedCustom = data.rooms.find((r: LanguageRoom) => r.id === initialRoomParam);
            const customRoomTeacherId = matchedCustom
              ? extractTeacherIdFromRoomId(
                  matchedCustom.id,
                  INITIAL_PERSONAL_TEACHERS.map((t) => t.id)
                )
              : null;
            if (
              matchedCustom &&
              (!isTeacherClassroomRoomId(matchedCustom.id) ||
                hasActiveAccessForTeacher(
                  readStoredTeacherAccessPasses(latestUserProfileRef.current.id),
                  customRoomTeacherId
                ))
            ) {
              setCurrentRoom(matchedCustom);
            }
          }
        }
      })
      .catch(() => {
        roomsHydratedRef.current = false;
      });

    if (
      initialRoomParam &&
      !findRoomByCode(LANGUAGE_ROOMS, initialRoomParam) &&
      (!isTeacherClassroomRoomId(initialRoomParam) ||
        hasActiveAccessForTeacher(
          readStoredTeacherAccessPasses(latestUserProfileRef.current.id),
          extractTeacherIdFromRoomId(
            initialRoomParam,
            INITIAL_PERSONAL_TEACHERS.map((t) => t.id)
          )
        ))
    ) {
      fetchWithTimeout(`/api/rooms/${encodeURIComponent(initialRoomParam)}`, { signal: controller.signal }, 8000)
        .then(async (res) => {
          if (!res.ok) return null;
          return res.json();
        })
        .then((data) => {
          if (data && data.room && data.room.id) {
            setCurrentRoom(data.room);
            const lang = SUPPORTED_LANGUAGES.find((l) => l.code === data.room.languageCode);
            if (lang) setSelectedLanguage(lang);
            setActiveTab('chat-room');
            setInitialChatOpen(false);
            setIsInsideRoom(true);
          } else {
            setIsInsideRoom(false);
            try {
              const cleanedUrl = new URL(window.location.href);
              cleanedUrl.searchParams.delete('room');
              window.history.replaceState({}, '', cleanedUrl.pathname + cleanedUrl.search);
            } catch {}
            showToast('Room does not exist. Please check the room code.');
          }
        })
        .catch(() => {
          setIsInsideRoom(false);
          showToast('Room does not exist. Please check the room code.');
        });
    }

    return () => controller.abort();
  }, [isLoggedIn]);

  // Re-check room param parsing once (URL deep link handling)
  useEffect(() => {
    if (initialRoomParam && isTeacherClassroomRoomId(initialRoomParam)) {
      loadPersonalTeachersData();
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab') as ActiveTab | null;
      if (tabParam && VALID_TABS.includes(tabParam)) {
        setActiveTab(tabParam);
      }

      const subtabParam = params.get('subtab') as 'analyzer' | 'practice-drills' | 'pronunciation-trainer' | null;
      if (subtabParam && ['analyzer', 'practice-drills', 'pronunciation-trainer'].includes(subtabParam)) {
        setLabSubTab(subtabParam);
      }

      if (params.get('autostart') === '1') {
        setShowOnboarding(false);
      }

      const roomParam = params.get('room');
      if (roomParam) {
        const roomTeacherId = isTeacherClassroomRoomId(roomParam)
          ? extractTeacherIdFromRoomId(
              roomParam,
              INITIAL_PERSONAL_TEACHERS.map((t) => t.id)
            )
          : null;
        if (
          isTeacherClassroomRoomId(roomParam) &&
          !hasActiveAccessForTeacher(
            readStoredTeacherAccessPasses(latestUserProfileRef.current.id),
            roomTeacherId
          )
        ) {
          const matchedTeacher = roomTeacherId
            ? INITIAL_PERSONAL_TEACHERS.find((t) => t.id === roomTeacherId)
            : undefined;
          setActiveTab('teachers');
          setIsInsideRoom(false);
          setPendingTeacherAction({
            type: 'enter-room',
            roomId: roomParam,
            teacher: matchedTeacher
          });
          setIsTeacherPaymentModalOpen(true);
        } else {
          const matchedBuiltin = findRoomByCode(LANGUAGE_ROOMS, roomParam);
          if (matchedBuiltin) {
            setCurrentRoom(matchedBuiltin);
            const lang = SUPPORTED_LANGUAGES.find((l) => l.code === matchedBuiltin.languageCode);
            if (lang) setSelectedLanguage(lang);
            setActiveTab('chat-room');
            setInitialChatOpen(false);
            setIsInsideRoom(true);
          } else {
            // Non-builtin room code is verified by /api/rooms/:id lookup above; never fabricate a new room here
            setIsInsideRoom(false);
          }
        }
      }
    } catch {
      // Ignore URL search param errors
    }
  }, []);

  // Immediately hydrate cached per-teacher passes from localStorage per learner account
  useEffect(() => {
    if (!userProfile.id) return;
    const cached = readStoredTeacherAccessPasses(userProfile.id);
    setTeacherAccessPasses(cached);
    teacherAccessHydratedForRef.current = null;
  }, [userProfile.id, userProfile.email]);

  // Lazily fetch teachers, bookings, and access passes when secondary sections open
  useEffect(() => {
    const needsTeachers =
      activeTab === 'teachers' ||
      activeTab === 'events-calendar' ||
      activeTab === 'events-games' ||
      isTeacherPaymentModalOpen ||
      Boolean(postPaymentBookingTeacher) ||
      isNotificationDrawerOpen ||
      (isInsideRoom && isTeacherClassroomRoomId(currentRoom.id));

    if (!needsTeachers) return;
    loadPersonalTeachersData();
    if (userProfile.id) {
      loadTeacherAccessData(userProfile.id, userProfile.email);
    }
  }, [
    activeTab,
    isTeacherPaymentModalOpen,
    postPaymentBookingTeacher,
    isNotificationDrawerOpen,
    isInsideRoom,
    currentRoom.id,
    userProfile.id,
    userProfile.email,
    loadPersonalTeachersData,
    loadTeacherAccessData
  ]);

  // Periodically check per-teacher pass expiry while app stays open
  useEffect(() => {
    if (teacherAccessPasses.length === 0) return;
    const interval = setInterval(() => {
      const now = Date.now();
      if (teacherAccessPasses.some((pass) => now >= pass.expiresAt)) {
        setAlertCheckTick((prev) => prev + 1);
      }
    }, 30_000);
    return () => clearInterval(interval);
  }, [teacherAccessPasses]);

  const buildUrlWithParams = useCallback((nextParams: Record<string, string | undefined>) => {
    try {
      const currentParams = new URLSearchParams(window.location.search);
      const out = new URLSearchParams();
      if (currentParams.get('autostart') === '1') {
        out.set('autostart', '1');
      }
      for (const [k, v] of Object.entries(nextParams)) {
        if (v) out.set(k, v);
      }
      const qs = out.toString();
      return qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    } catch {
      return window.location.pathname;
    }
  }, []);

  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 3200);
  };

  const handleLoginSuccess = (
    profile: UserProfile,
    targetLanguage: LanguageInfo,
    sessionToken?: string,
    learningStats?: PersistedLearningStats
  ) => {
    const restoredVocab =
      learningStats && learningStats.statsSource === 'real' && Array.isArray(learningStats.vocabulary)
        ? learningStats.vocabulary
        : [];
    const restoredSeen =
      learningStats && learningStats.statsSource === 'real' && Array.isArray(learningStats.seenCorrectionIds)
        ? new Set(learningStats.seenCorrectionIds.map(String))
        : new Set<string>();

    seenCorrectionIdsRef.current = restoredSeen;
    setVocabulary(restoredVocab);

    const canonicalNative = persistStoredNativeLanguage(profile.nativeLanguage);
    const sanitizedProfile = sanitizeToRealStatsProfile(
      { ...profile, nativeLanguage: canonicalNative },
      restoredVocab
    );
    setUserProfile(sanitizedProfile);
    setSelectedLanguage(targetLanguage);

    if (invitedRoomId) {
      const invitedTeacherId = isTeacherClassroomRoomId(invitedRoomId)
        ? extractTeacherIdFromRoomId(
            invitedRoomId,
            personalTeachers.map((t) => t.id)
          )
        : null;
      if (
        isTeacherClassroomRoomId(invitedRoomId) &&
        !hasActiveAccessForTeacher(
          readStoredTeacherAccessPasses(sanitizedProfile.id),
          invitedTeacherId
        )
      ) {
        const matchedTeacher = invitedTeacherId
          ? personalTeachers.find((t) => t.id === invitedTeacherId)
          : undefined;
        setActiveTab('teachers');
        setIsInsideRoom(false);
        setPendingTeacherAction({
          type: 'enter-room',
          roomId: invitedRoomId,
          teacher: matchedTeacher
        });
        setIsTeacherPaymentModalOpen(true);
        setInvitedRoomId(null);
      } else {
        const invitedRoom = resolveRoomFromId(invitedRoomId, roomsList, targetLanguage);
        setCurrentRoom(invitedRoom);
        setActiveTab('chat-room');
        setInitialChatOpen(false);
        setIsInsideRoom(true);
        setInvitedRoomId(null);
      }
    } else {
      const matchingRoom = roomsList.find((r) => r.languageCode === targetLanguage.code) || roomsList[0];
      setCurrentRoom(matchingRoom);
    }

    setIsLoggedIn(true);
    setShowOnboarding(false);
    setAuthSessionToken(sessionToken || null);
    try {
      localStorage.setItem(REAL_STATS_MIGRATED_KEY, '1');
      localStorage.setItem('lernwelt_vocab_deck', JSON.stringify(restoredVocab));
      localStorage.setItem(SEEN_CORRECTIONS_STORAGE_KEY, JSON.stringify(Array.from(restoredSeen)));
      if (sanitizedProfile.streak) {
        localStorage.setItem(REAL_STREAK_STORAGE_KEY, JSON.stringify(sanitizedProfile.streak));
      } else {
        localStorage.removeItem(REAL_STREAK_STORAGE_KEY);
      }
      localStorage.setItem(SELECTED_LANG_STORAGE_KEY, targetLanguage.code);
      localStorage.setItem('lernwelt_user', JSON.stringify(sanitizedProfile));
      localStorage.setItem(
        VERIFIED_SESSION_STORAGE_KEY,
        JSON.stringify({
          user: sanitizedProfile
        })
      );
    } catch {}
    showToast(
      t('toast.welcome', canonicalNative, {
        id: sanitizedProfile.verifiedId || '',
        name: sanitizedProfile.name
      })
    );
  };

  const handleLogout = () => {
    const uiLang = userProfile.nativeLanguage;
    try {
      localStorage.removeItem('lernwelt_user');
      localStorage.removeItem(VERIFIED_SESSION_STORAGE_KEY);
      localStorage.removeItem(SELECTED_LANG_STORAGE_KEY);
      localStorage.removeItem(REAL_STREAK_STORAGE_KEY);
      localStorage.removeItem('lernwelt_vocab_deck');
      localStorage.removeItem(SEEN_CORRECTIONS_STORAGE_KEY);
    } catch {}
    setAuthSessionToken(null);
    seenCorrectionIdsRef.current = new Set();
    setVocabulary([]);
    setIsRandomMatchActive(false);
    setTeacherAccessPasses([]);
    setIsTeacherPaymentModalOpen(false);
    setPendingTeacherAction(null);
    setUserProfile((prev) => sanitizeToRealStatsProfile({ ...prev, statsSource: undefined, isVerified: false, verifiedId: undefined }, []));
    import('./services/gmailService')
      .then((m) => m.signOutFromGmail())
      .catch(() => {});
    realtimePresence.cleanup();
    setIsLoggedIn(false);
    showToast(t('toast.signedOut', uiLang));
  };

  const handleAcceptIncomingCall = (mode: 'video' | 'audio') => {
    if (!incomingCall) return;
    realtimePresence.respondToCall(incomingCall.caller.id, true, incomingCall.roomId);

    const matchingRoom = roomsList.find((r) => r.id === incomingCall.roomId) || {
      ...currentRoom,
      id: incomingCall.roomId,
      title: `${incomingCall.caller.name}'s Call`,
      host: {
        ...currentRoom.host,
        name: incomingCall.caller.name,
        avatarUrl: incomingCall.caller.avatarUrl
      }
    };

    setCurrentRoom(matchingRoom);
    setAutoStartMediaMode(mode === 'video' ? 'video-and-audio' : 'audio-only');
    setInitialChatOpen(false);
    setIsInsideRoom(true);
    setActiveTab('chat-room');
    setIncomingCall(null);
    showToast(t('toast.connectedCall', userProfile.nativeLanguage, { name: incomingCall.caller.name }));
  };

  const handleDeclineIncomingCall = () => {
    if (!incomingCall) return;
    realtimePresence.respondToCall(incomingCall.caller.id, false, incomingCall.roomId);
    setIncomingCall(null);
    showToast(t('toast.callDeclined', userProfile.nativeLanguage));
  };

  const handleDirectCallVerifiedPeer = (peer: OnlineUser, mode: 'video' | 'audio') => {
    const privateRoomId = generateUniqueRoomCode(roomsList.map((r) => r.id));
    const callRoom: LanguageRoom = {
      id: privateRoomId,
      languageCode: selectedLanguage.code,
      languageName: selectedLanguage.name,
      flag: selectedLanguage.flag,
      title: `Verified Call · ${peer.name}`,
      subtitle: `${userProfile.name} & ${peer.name} · Video, Screen Share & Personal Chat`,
      currentTopic: `Verified 1-on-1 Session (${peer.verifiedId || 'Verified'})`,
      levelRange: 'Verified Members',
      activeLearnersCount: 2,
      activeNativesCount: 2,
      roomKind: 'direct-call',
      createdByUserId: userProfile.id,
      welcomeMessage: `Connected in private verified room with ${peer.name}!`,
      suggestedPhrases: ['Hi! Can you hear and see me clearly?', 'Feel free to share your screen anytime!'],
      host: {
        id: peer.id,
        name: peer.name,
        avatarUrl: peer.avatarUrl,
        country: peer.country || 'Global',
        countryCode: '🌍',
        nativeLanguage: peer.nativeLanguage || 'English',
        learningLanguage: peer.learningLanguage || selectedLanguage.name,
        learningLevel: 'B1',
        rating: 5.0,
        reviewCount: 1,
        sessionsCompleted: 1,
        isOnline: true,
        interests: ['Verified Exchange'],
        bio: `Verified Learner (${peer.verifiedId || 'Verified'})`,
        availability: 'Available Now',
        verifiedNative: true
      }
    };

    fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ room: callRoom })
    }).catch(() => {});

    realtimePresence.initiateCall(peer.id, privateRoomId, mode);
    setCurrentRoom(callRoom);
    setAutoStartMediaMode(mode === 'video' ? 'video-and-audio' : 'audio-only');
    setInitialChatOpen(false);
    setIsInsideRoom(true);
    setActiveTab('chat-room');
    showToast(t('toast.callingPeer', userProfile.nativeLanguage, { name: peer.name }));
  };

  const handleOnboardingComplete = (language: LanguageInfo, level: CEFRLevel, goal: string) => {
    setSelectedLanguage(language);
    const matchingRoom = roomsList.find((r) => r.languageCode === language.code) || LANGUAGE_ROOMS[0];
    setCurrentRoom(matchingRoom);

    try {
      localStorage.setItem(SELECTED_LANG_STORAGE_KEY, language.code);
    } catch {}

    setUserProfile((prev) => {
      const updatedTargets = [
        { language: language.name, level, goal },
        ...prev.targetLanguages.filter((t) => t.language.toLowerCase() !== language.name.toLowerCase())
      ];
      const next: UserProfile = {
        ...prev,
        targetLanguages: updatedTargets
      };
      try {
        localStorage.setItem('lernwelt_user', JSON.stringify(next));
        if (next.isVerified && next.verifiedId) {
          localStorage.setItem(VERIFIED_SESSION_STORAGE_KEY, JSON.stringify({ user: next }));
        }
      } catch {}

      if (next.isVerified && next.email) {
        fetch('/api/auth/update-profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: next.id,
            email: next.email,
            name: next.name,
            nativeLanguage: next.nativeLanguage,
            bio: next.bio,
            country: next.country,
            timezone: next.timezone,
            targetLanguageCode: language.code,
            level,
            targetLanguages: updatedTargets
          })
        }).catch(() => {});
      }
      return next;
    });

    setShowOnboarding(false);
    showToast(
      t('toast.onboardingReady', userProfile.nativeLanguage, {
        flag: language.flag,
        lang: localizeLanguageName(language.name, userProfile.nativeLanguage)
      })
    );
  };

  const resolveTeacherForRoomId = useCallback(
    (roomId?: string | null, event?: CalendarEvent): PersonalTeacher | undefined => {
      const matchedBooking = teacherBookings.find(
        (b) =>
          (roomId && b.roomId === roomId) ||
          (event && event.id === `teacher_booking_${b.id}`)
      );
      const extractedId =
        matchedBooking?.teacherId ||
        extractTeacherIdFromRoomId(
          roomId,
          personalTeachers.map((pt) => pt.id)
        );

      const matchedTeacher =
        personalTeachers.find(
          (pt) =>
            (extractedId && pt.id.toLowerCase() === extractedId.toLowerCase()) ||
            (event && pt.name === event.hostName)
        ) ||
        (matchedBooking
          ? {
              id: matchedBooking.teacherId,
              name: matchedBooking.teacherName,
              avatarUrl: matchedBooking.teacherAvatar,
              country: 'Global',
              flag: matchedBooking.flag,
              languageCode: matchedBooking.languageCode,
              languageName: matchedBooking.languageName,
              alsoSpeaks: ['English'],
              cefrRange: 'All Levels',
              specialties: [matchedBooking.focusArea],
              credentials: 'Personal Language Teacher',
              yearsExperience: 5,
              rating: 5.0,
              lessonsCompleted: 20,
              availability: 'Available Now' as const,
              nextAvailableSlots: [matchedBooking.slotLabel],
              bio: matchedBooking.learningGoal,
              lessonFocus: matchedBooking.learningGoal,
              accessLabel: `₹${getTeacherMonthlyPriceInr(matchedBooking.teacherId)} / Month Pass`
            }
          : undefined);

      return matchedTeacher;
    },
    [personalTeachers, teacherBookings]
  );

  const handleSelectRoom = (room: LanguageRoom) => {
    if (room.roomKind === 'teacher-classroom' || isTeacherClassroomRoomId(room.id)) {
      const targetTeacher = resolveTeacherForRoomId(room.id);
      const targetTeacherId =
        targetTeacher?.id ||
        extractTeacherIdFromRoomId(
          room.id,
          personalTeachers.map((pt) => pt.id)
        );
      if (!hasActiveAccessForTeacher(teacherAccessPasses, targetTeacherId)) {
        requestTeacherPayment({
          type: 'enter-room',
          roomId: room.id,
          teacher: targetTeacher
        });
        return;
      }
    }
    setCurrentRoom(room);
    const lang = SUPPORTED_LANGUAGES.find((l) => l.code === room.languageCode);
    if (lang) {
      setSelectedLanguage(lang);
      try {
        localStorage.setItem(SELECTED_LANG_STORAGE_KEY, lang.code);
      } catch {}
    }
    setAutoStartMediaMode(undefined);
    setInitialChatOpen(false);
    setIsInsideRoom(true);
    try {
      const nextUrl = buildUrlWithParams({ room: room.id, tab: 'chat-room' });
      window.history.replaceState({}, '', nextUrl);
    } catch {}
    showToast(t('toast.enteredRoom', userProfile.nativeLanguage, { flag: room.flag, title: room.title }));
  };

  const handleCreateCustomRoom = (room: LanguageRoom) => {
    if (isDirectoryVisibleRoom(room)) {
      setRoomsList((prev) => (prev.some((r) => r.id === room.id) ? prev : [room, ...prev]));
    }
    setCurrentRoom(room);
    const lang = SUPPORTED_LANGUAGES.find((l) => l.code === room.languageCode);
    if (lang) setSelectedLanguage(lang);
    setInitialChatOpen(false);
    setIsInsideRoom(true);

    fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ room })
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.room?.id && data.room.id !== room.id) {
          const savedRoom: LanguageRoom = data.room;
          if (isDirectoryVisibleRoom(savedRoom)) {
            setRoomsList((prev) =>
              prev.map((r) => (r.id === room.id ? savedRoom : r))
            );
          }
          setCurrentRoom(savedRoom);
          try {
            const nextUrl = buildUrlWithParams({ room: savedRoom.id, tab: 'chat-room' });
            window.history.replaceState({}, '', nextUrl);
          } catch {}
        }
      })
      .catch(() => {});

    try {
      const nextUrl = buildUrlWithParams({ room: room.id, tab: 'chat-room' });
      window.history.replaceState({}, '', nextUrl);
    } catch {}

    showToast(t('toast.createdRoom', userProfile.nativeLanguage, { flag: room.flag, title: room.title }));
  };

  const handleSaveToVocabDeck = (item: Partial<VocabularyWord>) => {
    const newWord: VocabularyWord = {
      id: 'voc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      word: (item.word || 'New Word').trim(),
      translation: (item.translation || '').trim(),
      language: item.language || selectedLanguage.name,
      cefrLevel: item.cefrLevel || 'B2',
      contextSentence: (item.contextSentence || '').trim(),
      mastered: false,
      nextReviewDate: new Date(Date.now() + 86400000).toISOString().split('T')[0],
      tags: item.tags && item.tags.length > 0 ? item.tags : ['Saved Phrase']
    };

    setVocabulary((prev) => [newWord, ...prev]);
    setUserProfile((prev) => ({
      ...prev,
      wordsLearned: prev.wordsLearned + 1,
      statsSource: 'real'
    }));
    showToast(t('toast.savedVocab', userProfile.nativeLanguage, { word: newWord.word }));
  };

  const handleToggleMastered = (id: string) => {
    setVocabulary((prev) => prev.map((w) => (w.id === id ? { ...w, mastered: !w.mastered } : w)));
  };

  const handleDeleteWord = (id: string) => {
    setVocabulary((prev) => {
      const next = prev.filter((w) => w.id !== id);
      setUserProfile((p) => ({ ...p, wordsLearned: next.length, statsSource: 'real' }));
      return next;
    });
  };

  const recordCorrection = useCallback((id: string, count: number) => {
    if (!id || count <= 0) return;
    setUserProfile((prev) => {
      const applied = applyRealCorrectionEvent(prev, { id, count }, seenCorrectionIdsRef.current);
      if (applied.added > 0) {
        seenCorrectionIdsRef.current = applied.nextSeenIds;
        try {
          localStorage.setItem(
            SEEN_CORRECTIONS_STORAGE_KEY,
            JSON.stringify(Array.from(applied.nextSeenIds).slice(-500))
          );
        } catch {}
      }
      return applied.profile;
    });
  }, []);

  const handleAnalysisCorrection = useCallback(
    (result: CorrectionResult) => {
      const count = computeCorrectionCountFromAnalysis(result);
      if (count > 0) {
        const eventId = result.id || `corr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        recordCorrection(eventId, count);
      }
    },
    [recordCorrection]
  );

  const handlePronunciationEvaluated = useCallback(
    (result: PronunciationResult, evalId: string) => {
      const count = computeCorrectionCountFromPronunciation(result);
      if (count > 0) {
        recordCorrection(evalId, count);
      }
    },
    [recordCorrection]
  );

  const handleUpdateProfile = (updated: Partial<UserProfile>) => {
    const canonicalNative = updated.nativeLanguage
      ? persistStoredNativeLanguage(updated.nativeLanguage)
      : undefined;
    const primaryTarget = updated.targetLanguages?.[0]?.language;
    if (primaryTarget) {
      const matchedLang = SUPPORTED_LANGUAGES.find(
        (l) => l.name.toLowerCase() === primaryTarget.toLowerCase()
      );
      if (matchedLang) {
        setSelectedLanguage(matchedLang);
        try {
          localStorage.setItem(SELECTED_LANG_STORAGE_KEY, matchedLang.code);
        } catch {}
      }
    }

    setUserProfile((prev) => {
      const next = {
        ...prev,
        ...updated,
        ...(canonicalNative ? { nativeLanguage: canonicalNative } : {})
      };
      try {
        localStorage.setItem('lernwelt_user', JSON.stringify(next));
        if (next.streak) {
          localStorage.setItem(REAL_STREAK_STORAGE_KEY, JSON.stringify(next.streak));
        }
        if (next.isVerified && next.verifiedId) {
          localStorage.setItem(
            VERIFIED_SESSION_STORAGE_KEY,
            JSON.stringify({ user: next })
          );
        }
      } catch {}
      return next;
    });
  };

  const requestTeacherPayment = useCallback(
    (
      action:
        | TeacherPaymentRequestAction
        | { type: 'join-calendar-room'; roomId: string; event?: CalendarEvent; teacher?: PersonalTeacher }
        | { type: 'enter-room'; teacher?: PersonalTeacher; roomId?: string }
    ) => {
      const targetTeacher =
        ('teacher' in action && action.teacher) ||
        ('roomId' in action
          ? resolveTeacherForRoomId(
              action.roomId,
              'event' in action ? action.event : undefined
            )
          : undefined);
      setPendingTeacherAction({ ...action, teacher: targetTeacher });
      setIsTeacherPaymentModalOpen(true);
      const requiredPrice = getTeacherMonthlyPriceInr(targetTeacher?.id);
      showToast(
        t('teachers.payRequiredToast', latestUserProfileRef.current.nativeLanguage, {
          name: targetTeacher?.name || 'this teacher'
        }).replace(/₹999/g, `₹${requiredPrice}`)
      );
    },
    [resolveTeacherForRoomId]
  );

  const enterTeacherClassroomAuthorized = useCallback(
    (teacher: PersonalTeacher, explicitUser?: UserProfile) => {
      const activeUser = explicitUser || latestUserProfileRef.current;
      const classroomRoom = buildTeacherClassroomRoom(teacher, activeUser.name);
      setCurrentRoom(classroomRoom);
      const lang = SUPPORTED_LANGUAGES.find((l) => l.code === teacher.languageCode);
      if (lang) setSelectedLanguage(lang);
      setAutoStartMediaMode(undefined);
      setInitialChatOpen(true);
      setIsInsideRoom(true);
      setActiveTab('chat-room');

      fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          room: classroomRoom,
          userId: activeUser.id,
          userEmail: activeUser.email
        })
      }).catch(() => {});

      try {
        const nextUrl = buildUrlWithParams({ room: classroomRoom.id, tab: 'chat-room' });
        window.history.replaceState({}, '', nextUrl);
      } catch {}

      showToast(t('toast.enteredClassroom', activeUser.nativeLanguage, { name: teacher.name }));
    },
    [buildUrlWithParams]
  );

  const handleStartLessonWithTeacher = (teacher: PersonalTeacher) => {
    if (!hasActiveAccessForTeacher(teacherAccessPasses, teacher.id)) {
      requestTeacherPayment({ type: 'enter-room', teacher });
      return;
    }
    enterTeacherClassroomAuthorized(teacher);
  };

  const joinCalendarEventRoomAuthorized = useCallback(
    (roomId: string, event?: CalendarEvent) => {
      const isTeacherEvent =
        (event && isTeacherBookingCalendarEventId(event.id)) ||
        isTeacherClassroomRoomId(roomId);

      let resolvedRoom: LanguageRoom | undefined = roomsList.find((r) => r.id === roomId);

      if (!resolvedRoom && isTeacherEvent) {
        const matchedBooking = teacherBookings.find(
          (b) =>
            b.roomId === roomId ||
            (event && event.id === `teacher_booking_${b.id}`)
        );
        const matchedTeacher =
          personalTeachers.find(
            (pt) =>
              (matchedBooking && pt.id === matchedBooking.teacherId) ||
              (event && pt.name === event.hostName)
          ) ||
          (matchedBooking
            ? {
                id: matchedBooking.teacherId,
                name: matchedBooking.teacherName,
                avatarUrl: matchedBooking.teacherAvatar,
                country: 'Global',
                flag: matchedBooking.flag,
                languageCode: matchedBooking.languageCode,
                languageName: matchedBooking.languageName,
                alsoSpeaks: ['English'],
                cefrRange: 'All Levels',
                specialties: [matchedBooking.focusArea],
                credentials: 'Personal Language Teacher',
                yearsExperience: 5,
                rating: 5.0,
                lessonsCompleted: 20,
                availability: 'Available Now' as const,
                nextAvailableSlots: [matchedBooking.slotLabel],
                bio: matchedBooking.learningGoal,
                lessonFocus: matchedBooking.learningGoal,
                accessLabel: `₹${getTeacherMonthlyPriceInr(matchedBooking.teacherId)} / Month Pass`
              }
            : undefined);

        if (matchedTeacher) {
          const classroom = buildTeacherClassroomRoom(matchedTeacher, latestUserProfileRef.current.name);
          resolvedRoom = roomId ? { ...classroom, id: roomId } : classroom;
        }
      }

      if (!resolvedRoom) {
        const eventLang = event?.languageCode;
        resolvedRoom =
          (eventLang ? roomsList.find((r) => r.languageCode === eventLang) : undefined) ||
          roomsList[0];
      }

      setCurrentRoom(resolvedRoom);
      const lang = SUPPORTED_LANGUAGES.find((l) => l.code === resolvedRoom.languageCode);
      if (lang) setSelectedLanguage(lang);
      setAutoStartMediaMode(undefined);
      setInitialChatOpen(false);
      setIsInsideRoom(true);
      setActiveTab('chat-room');
      showToast(
        t('toast.joinedEvent', latestUserProfileRef.current.nativeLanguage, {
          flag: resolvedRoom.flag,
          title: event?.title || resolvedRoom.title
        })
      );
    },
    [personalTeachers, roomsList, teacherBookings]
  );

  const handleJoinCalendarEventRoom = useCallback(
    (roomId: string, event?: CalendarEvent) => {
      const isTeacherEvent =
        (event && isTeacherBookingCalendarEventId(event.id)) ||
        isTeacherClassroomRoomId(roomId);

      if (isTeacherEvent) {
        const targetTeacher = resolveTeacherForRoomId(roomId, event);
        const targetTeacherId =
          targetTeacher?.id ||
          extractTeacherIdFromRoomId(
            roomId,
            personalTeachers.map((pt) => pt.id)
          );
        if (!hasActiveAccessForTeacher(teacherAccessPasses, targetTeacherId)) {
          requestTeacherPayment({
            type: 'join-calendar-room',
            roomId,
            event,
            teacher: targetTeacher
          });
          return;
        }
      }

      joinCalendarEventRoomAuthorized(roomId, event);
    },
    [
      joinCalendarEventRoomAuthorized,
      personalTeachers,
      requestTeacherPayment,
      resolveTeacherForRoomId,
      teacherAccessPasses
    ]
  );

  useEffect(() => {
    if (!isLoggedIn) return;

    const runTenMinuteAlertCheck = () => {
      const currentPermission = getBrowserNotificationPermission();
      setBrowserNotificationPermission((prev) =>
        prev === currentPermission ? prev : currentPermission
      );

      const dueAlerts = findDueTenMinuteEvents(
        calendarEvents,
        Date.now(),
        triggered10mAlertKeysRef.current
      );

      if (dueAlerts.length === 0) return;

      for (const dueAlert of dueAlerts) {
        triggered10mAlertKeysRef.current.add(dueAlert.triggerKey);
        const dispatched = dispatchBrowserEventNotification(dueAlert, {
          uiLang: latestUserProfileRef.current.nativeLanguage,
          onClick: (evt) => {
            if (evt.roomId) {
              handleJoinCalendarEventRoom(evt.roomId, evt);
            } else {
              setActiveTab('events-calendar');
              setIsInsideRoom(false);
            }
          }
        });
        showToast(dispatched.title);
        if (latestAudioNotifEnabledRef.current) {
          playIncomingMessageChime({ enabled: true });
        }
      }

      persistTriggeredEventAlertKeys(triggered10mAlertKeysRef.current);
      setAlertCheckTick((prev) => prev + 1);
    };

    runTenMinuteAlertCheck();
    const intervalId = setInterval(runTenMinuteAlertCheck, 15_000);
    return () => clearInterval(intervalId);
  }, [isLoggedIn, calendarEvents, handleJoinCalendarEventRoom]);

  const handleBookTeacherSession = async (
    booking: TeacherLessonBooking,
    teacher: PersonalTeacher
  ) => {
    if (!hasActiveAccessForTeacher(teacherAccessPasses, teacher.id)) {
      requestTeacherPayment({ type: 'book-lesson', teacher });
      throw new Error('TEACHER_PASS_REQUIRED');
    }

    const classroomRoom = buildTeacherClassroomRoom(teacher, userProfile.name);

    const res = await fetch('/api/teachers/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        booking,
        classroomRoom,
        userEmail: userProfile.email
      })
    });

    if (res.status === 402) {
      requestTeacherPayment({ type: 'book-lesson', teacher });
      throw new Error('TEACHER_PASS_REQUIRED');
    }

    if (!res.ok) {
      throw new Error('BOOKING_FAILED');
    }

    const data = await res.json();
    const confirmedBooking = data?.booking || booking;
    setTeacherBookings((prev) => mergeTeacherBookings(prev, confirmedBooking));

    showToast(
      t('toast.bookedTeacher', userProfile.nativeLanguage, {
        name: teacher.name,
        slot: booking.slotLabel
      })
    );
  };

  const handleCancelTeacherBooking = async (bookingId: string) => {
    setTeacherBookings((prev) =>
      prev.map((b) => (b.id === bookingId ? { ...b, status: 'cancelled' } : b))
    );

    try {
      const res = await fetch(`/api/teachers/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.booking) {
          setTeacherBookings((prev) => mergeTeacherBookings(prev, data.booking));
        }
      }
    } catch {}

    showToast(t('toast.cancelledBooking', userProfile.nativeLanguage));
  };

  const handleSubmitTeacherApplication = async (
    input: TeacherApplicationInput
  ): Promise<TeacherApplicationSubmitResult> => {
    const { getGmailAccessToken } = await import('./services/gmailService');
    const token = getGmailAccessToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch('/api/teachers/applications', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...input,
        applicantUserId: userProfile.id
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Could not send teacher application right now.');
    }

    const result = data as TeacherApplicationSubmitResult;
    showToast(
      t(
        result.emailDelivery?.sent ? 'toast.teacherApplicationSent' : 'toast.teacherApplicationSaved',
        userProfile.nativeLanguage
      )
    );
    return result;
  };

  const handleSendTeacherApplicationViaGmail = async (
    applicationId: string
  ): Promise<TeacherApplicationSubmitResult> => {
    const { getGmailAccessToken, signInToGmail } = await import('./services/gmailService');
    let token = getGmailAccessToken();
    if (!token) {
      const authResult = await signInToGmail();
      token = authResult.accessToken;
    }

    let res = await fetch(`/api/teachers/applications/${encodeURIComponent(applicationId)}/send-gmail`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      }
    });

    if (res.status === 401) {
      const refreshed = await signInToGmail();
      res = await fetch(`/api/teachers/applications/${encodeURIComponent(applicationId)}/send-gmail`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${refreshed.accessToken}`
        }
      });
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Could not send email via Gmail.');
    }

    showToast(t('toast.teacherApplicationSent', userProfile.nativeLanguage));
    return data as TeacherApplicationSubmitResult;
  };

  const handleCheckInToday = () => {
    setUserProfile((prev) => {
      const currentStreakData = initializeRealUserStreak(prev.streak);
      const updated = performDailyCheckIn(currentStreakData);
      try {
        localStorage.setItem(REAL_STREAK_STORAGE_KEY, JSON.stringify(updated));
      } catch {}
      return {
        ...prev,
        streakDays: updated.streakDays,
        streak: updated,
        statsSource: 'real'
      };
    });

    showToast(t('toast.streakUp', userProfile.nativeLanguage));
  };

  const handleDrillCompleted = (_drill: PracticeDrill, xp: number) => {
    setUserProfile((prev) => {
      const currentStreakData = initializeRealUserStreak(prev.streak);
      const res = recordDrillCompletion(currentStreakData, xp, 0);
      try {
        localStorage.setItem(REAL_STREAK_STORAGE_KEY, JSON.stringify(res.streak));
      } catch {}
      return {
        ...prev,
        streakDays: res.streak.streakDays,
        streak: res.streak,
        statsSource: 'real'
      };
    });
    showToast(t('toast.drillXp', userProfile.nativeLanguage, { xp }));
  };

  const handleMarkAllNotificationsRead = () => {
    setReadNotificationIds((prev) => {
      const next = new Set(prev);
      notifications.forEach((n) => next.add(n.id));
      return next;
    });
  };

  const handleMarkNotificationRead = (id: string) => {
    setReadNotificationIds((prev) => new Set(prev).add(id));
  };

  const handleDismissNotification = (id: string) => {
    setDismissedNotificationIds((prev) => new Set(prev).add(id));
  };

  const handleAcceptPartnerRequest = (requestId: string, partnerName: string) => {
    setPartnerRequests((prev) =>
      prev.map((r) => (r.id === requestId ? { ...r, status: 'accepted' as const } : r))
    );
    handleMarkNotificationRead(requestId);
    showToast(t('toast.connectedPartner', userProfile.nativeLanguage, { name: partnerName }));
  };

  const handleDeclinePartnerRequest = (requestId: string) => {
    setPartnerRequests((prev) =>
      prev.map((r) => (r.id === requestId ? { ...r, status: 'declined' as const } : r))
    );
    handleMarkNotificationRead(requestId);
    showToast(t('toast.declinedPartner', userProfile.nativeLanguage));
  };

  const handleNotificationAction = (notification: AppNotification) => {
    handleMarkNotificationRead(notification.id);
    setIsNotificationDrawerOpen(false);

    if (notification.actionPayload?.type === 'join-room') {
      const targetRoomId = notification.actionPayload.roomId;
      if (targetRoomId) {
        const isTeacherNotif =
          isTeacherClassroomRoomId(targetRoomId) || Boolean(notification.actionPayload.teacherId);
        if (isTeacherNotif) {
          const matchedTeacher =
            personalTeachers.find(
              (pt) => pt.id === notification.actionPayload?.teacherId
            ) || resolveTeacherForRoomId(targetRoomId);
          const targetTeacherId =
            notification.actionPayload.teacherId ||
            matchedTeacher?.id ||
            extractTeacherIdFromRoomId(
              targetRoomId,
              personalTeachers.map((pt) => pt.id)
            );
          if (!hasActiveAccessForTeacher(teacherAccessPasses, targetTeacherId)) {
            requestTeacherPayment({
              type: 'enter-room',
              teacher: matchedTeacher,
              roomId: targetRoomId
            });
            return;
          }
        }
        const existingRoom = roomsList.find((r) => r.id === targetRoomId);
        if (existingRoom) {
          setCurrentRoom(existingRoom);
        } else {
          const teacher = personalTeachers.find((t) => t.id === notification.actionPayload?.teacherId);
          if (teacher) {
            const classroomRoom = buildTeacherClassroomRoom(teacher, userProfile.name);
            setCurrentRoom(classroomRoom);
          }
        }
        setIsInsideRoom(true);
        setActiveTab('chat-room');
        showToast(t('toast.enteringLesson', userProfile.nativeLanguage, { title: notification.title }));
      }
    } else if (notification.actionPayload?.type === 'open-tab') {
      const targetTab = notification.actionPayload.tab as ActiveTab;
      if (targetTab) {
        if (targetTab === 'ai-drills') {
          setLabSubTab('practice-drills');
        } else if (targetTab === 'grammar-lab') {
          setLabSubTab('analyzer');
        }
        setActiveTab(targetTab);
        setIsInsideRoom(false);
        try {
          window.history.replaceState({}, '', buildUrlWithParams({ tab: targetTab }));
        } catch {}
      }
    } else if (notification.actionPayload?.type === 'direct-call') {
      setActiveTab('chat-room');
      showToast(
        t('toast.initiatingCall', userProfile.nativeLanguage, {
          name: notification.actionPayload.partnerName || 'partner'
        })
      );
    }
  };

  const handleNavigateWorkspaceTab = useCallback((tab: ActiveTab) => {
    if (tab === 'ai-drills') {
      setLabSubTab('practice-drills');
    } else if (tab === 'grammar-lab') {
      setLabSubTab('analyzer');
    }
    setActiveTab(tab);
    if (tab === 'chat-room') {
      setIsInsideRoom(false);
    }
    try {
      window.history.replaceState({}, '', buildUrlWithParams({ tab }));
    } catch {}
  }, [buildUrlWithParams]);

  const handleSelectTargetLanguage = useCallback((lang: LanguageInfo) => {
    setSelectedLanguage(lang);
    try {
      localStorage.setItem(SELECTED_LANG_STORAGE_KEY, lang.code);
    } catch {}

    setUserProfile((prev) => {
      const existing = prev.targetLanguages.find(
        (t) => t.language.toLowerCase() === lang.name.toLowerCase()
      );
      const promotedTarget = existing || {
        language: lang.name,
        level: 'B1' as CEFRLevel,
        goal: 'Conversational Fluency & Verified Exchange'
      };
      const updatedTargets = [
        promotedTarget,
        ...prev.targetLanguages.filter((t) => t.language.toLowerCase() !== lang.name.toLowerCase())
      ];
      const next: UserProfile = {
        ...prev,
        targetLanguages: updatedTargets
      };
      try {
        localStorage.setItem('lernwelt_user', JSON.stringify(next));
        if (next.isVerified && next.verifiedId) {
          localStorage.setItem(VERIFIED_SESSION_STORAGE_KEY, JSON.stringify({ user: next }));
        }
      } catch {}

      if (next.isVerified && next.email) {
        fetch('/api/auth/update-profile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: next.id,
            email: next.email,
            name: next.name,
            nativeLanguage: next.nativeLanguage,
            targetLanguageCode: lang.code,
            level: promotedTarget.level,
            targetLanguages: updatedTargets
          })
        }).catch(() => {});
      }
      return next;
    });

    const matchingRoom = roomsList.find((r) => r.languageCode === lang.code);
    if (matchingRoom) {
      setCurrentRoom(matchingRoom);
      showToast(
        t('toast.switchedRoom', userProfile.nativeLanguage, {
          flag: matchingRoom.flag,
          title: matchingRoom.title
        })
      );
    }
  }, [roomsList, userProfile.nativeLanguage]);

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen lw-dynamic-canvas text-slate-900 dark:text-[#F1F4FA] flex flex-col font-sans selection:bg-[#5C6AE0] selection:text-white w-full max-w-full overflow-x-hidden min-w-0">
        <LoginInterface
          onLoginSuccess={handleLoginSuccess}
          defaultLanguage={selectedLanguage}
          invitedRoomId={invitedRoomId}
        />
        {toastMessage && (
          <div className="fixed bottom-6 right-20 z-50 flex items-center gap-2 bg-white dark:bg-[#0E1422] text-slate-900 dark:text-[#F1F4FA] text-xs font-medium px-3.5 py-2.5 rounded-lg shadow-lg dark:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.8)] border border-slate-200 dark:border-[#283450]">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-[#8B97EE]" />
            <span>{toastMessage}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen lg:h-screen lw-dynamic-canvas text-slate-900 dark:text-[#F1F4FA] flex flex-col lg:flex-row font-sans selection:bg-[#5C6AE0] selection:text-white w-full max-w-full overflow-x-hidden min-w-0">
      {/* Desktop Left Navigation Sidebar */}
      <DesktopSidebar
        activeTab={activeTab}
        setActiveTab={handleNavigateWorkspaceTab}
        onGoHome={() => {
          setIsInsideRoom(false);
        }}
        selectedLanguage={selectedLanguage}
        setSelectedLanguage={handleSelectTargetLanguage}
        supportedLanguages={SUPPORTED_LANGUAGES}
        userProfile={userProfile}
        unreadNotificationCount={unreadNotificationCount}
        onOpenNotifications={() => setIsNotificationDrawerOpen(true)}
        onOpenOnboarding={() => setShowOnboarding(true)}
        onOpenStreak={() => setIsStreakModalOpen(true)}
        onLogout={handleLogout}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-0 lg:h-screen">
      {/* Global Top Utility Header */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={handleNavigateWorkspaceTab}
        onGoHome={() => {
          setIsInsideRoom(false);
        }}
        selectedLanguage={selectedLanguage}
        setSelectedLanguage={handleSelectTargetLanguage}
        supportedLanguages={SUPPORTED_LANGUAGES}
        userProfile={userProfile}
        unreadNotificationCount={unreadNotificationCount}
        onOpenNotifications={() => setIsNotificationDrawerOpen(true)}
        onOpenOnboarding={() => setShowOnboarding(true)}
        onOpenStreak={() => setIsStreakModalOpen(true)}
        onLogout={handleLogout}
      />

      {isNotificationDrawerOpen && (
        <Suspense fallback={null}>
          <NotificationDrawer
            isOpen={isNotificationDrawerOpen}
            onClose={() => setIsNotificationDrawerOpen(false)}
            onBackToHome={() => {
              setIsNotificationDrawerOpen(false);
              handleNavigateWorkspaceTab('chat-room');
            }}
            notifications={notifications}
            unreadCount={unreadNotificationCount}
            nativeLanguage={userProfile.nativeLanguage}
            onMarkAllAsRead={handleMarkAllNotificationsRead}
            onMarkAsRead={handleMarkNotificationRead}
            onDismiss={handleDismissNotification}
            onAcceptPartnerRequest={handleAcceptPartnerRequest}
            onDeclinePartnerRequest={handleDeclinePartnerRequest}
            onActionClick={handleNotificationAction}
          />
        </Suspense>
      )}

      {showOnboarding && (
        <Suspense fallback={null}>
          <LanguageOnboardingModal
            nativeLanguage={userProfile.nativeLanguage}
            onComplete={handleOnboardingComplete}
          />
        </Suspense>
      )}

      {isStreakModalOpen && (
        <Suspense fallback={null}>
          <StreakModal
            isOpen={isStreakModalOpen}
            onClose={() => setIsStreakModalOpen(false)}
            userProfile={userProfile}
            onCheckInToday={handleCheckInToday}
            onEnterPracticeRoom={() => {
              setIsStreakModalOpen(false);
              setInitialChatOpen(false);
              setActiveTab('chat-room');
              setIsInsideRoom(true);
            }}
          />
        </Suspense>
      )}

      {incomingCall && (
        <Suspense fallback={null}>
          <IncomingCallModal
            incomingCall={incomingCall}
            nativeLanguage={userProfile.nativeLanguage}
            onAccept={handleAcceptIncomingCall}
            onDecline={handleDeclineIncomingCall}
          />
        </Suspense>
      )}

      {isTeacherPaymentModalOpen && (
        <Suspense fallback={null}>
          <TeacherPaymentModal
            userProfile={userProfile}
            targetTeacher={
              pendingTeacherAction && 'teacher' in pendingTeacherAction
                ? pendingTeacherAction.teacher
                : undefined
            }
            onClose={() => {
              setIsTeacherPaymentModalOpen(false);
              setPendingTeacherAction(null);
            }}
            onPaymentSuccess={(pass) => {
              const updatedPasses = saveStoredTeacherAccessPass(pass);
              setTeacherAccessPasses(updatedPasses);
              setIsTeacherPaymentModalOpen(false);
              const actionToRun = pendingTeacherAction;
              setPendingTeacherAction(null);

              showToast(
                t('teachers.payUnlockedToast', userProfile.nativeLanguage, {
                  name: pass.teacherName || 'teacher',
                  date: formatTeacherPassDate(pass.expiresAt, userProfile.nativeLanguage)
                })
              );

              if (!actionToRun) return;
              if (actionToRun.type === 'enter-room') {
                if (actionToRun.teacher) {
                  enterTeacherClassroomAuthorized(actionToRun.teacher);
                } else if (actionToRun.roomId) {
                  joinCalendarEventRoomAuthorized(actionToRun.roomId);
                }
              } else if (actionToRun.type === 'book-lesson' && actionToRun.teacher) {
                setPostPaymentBookingTeacher(actionToRun.teacher);
              } else if (actionToRun.type === 'join-calendar-room') {
                joinCalendarEventRoomAuthorized(actionToRun.roomId, actionToRun.event);
              }
            }}
          />
        </Suspense>
      )}

      {postPaymentBookingTeacher && (
        <Suspense fallback={null}>
          <BookLessonModal
            teacher={postPaymentBookingTeacher}
            userProfile={userProfile}
            onClose={() => setPostPaymentBookingTeacher(null)}
            onConfirmBooking={handleBookTeacherSession}
          />
        </Suspense>
      )}

      {/* Main Body Content */}
      <main className="flex-1 w-full max-w-full min-w-0 lg:overflow-y-auto">
        {activeTab === 'chat-room' && !isInsideRoom && (
          <RoomsDirectory
            rooms={roomsList}
            selectedLanguage={selectedLanguage}
            onSelectRoom={handleSelectRoom}
            onNavigateTab={(tab) => {
              if (tab === 'ai-drills') {
                setLabSubTab('practice-drills');
              } else if (tab === 'grammar-lab') {
                setLabSubTab('analyzer');
              }
              setActiveTab(tab);
              try {
                window.history.replaceState({}, '', buildUrlWithParams({ tab }));
              } catch {}
            }}
            onCreateCustomRoom={handleCreateCustomRoom}
            userProfile={userProfile}
            onOpenOnboarding={() => setShowOnboarding(true)}
            onOpenStreak={() => setIsStreakModalOpen(true)}
            onCheckInStreak={handleCheckInToday}
            personalTeachers={personalTeachers}
            teacherBookings={teacherBookings}
            teacherAccessPasses={teacherAccessPasses}
            onRequireTeacherPayment={requestTeacherPayment}
            onStartLessonWithTeacher={handleStartLessonWithTeacher}
            onBookTeacherSession={handleBookTeacherSession}
            onNavigateLabSubTab={(subTab) => {
              setLabSubTab(subTab);
              setActiveTab('language-lab');
            }}
          />
        )}

        <Suspense fallback={<ViewFallback />}>
        {/* Verified Random Connect: Random Audio/Video Call + Screen Share + Personal Chat for Verified ID Users */}
        {activeTab === 'random-connect' && (
          <VerifiedRandomConnect
            userProfile={userProfile}
            selectedLanguage={selectedLanguage}
            roomsList={roomsList}
            onSelectRoom={handleSelectRoom}
            onSaveToVocabDeck={handleSaveToVocabDeck}
            onCorrectionReceived={handleAnalysisCorrection}
            onMatchStateChange={setIsRandomMatchActive}
            onRequireVerification={handleLogout}
            onDirectCallVerifiedPeer={handleDirectCallVerifiedPeer}
          />
        )}

        {/* Dedicated AI Language & Knowledge Coach */}
        {activeTab === 'ai-coach' && (
          <AICoachView
            selectedLanguage={selectedLanguage}
            userProfile={userProfile}
            onSaveToVocabDeck={handleSaveToVocabDeck}
            onCorrectionReceived={({ id, count }) => recordCorrection(id, count)}
          />
        )}

        {/* Dedicated Personal Teachers Page */}
        {activeTab === 'teachers' && (
          <PersonalTeachersView
            teachers={personalTeachers}
            bookings={teacherBookings}
            selectedLanguage={selectedLanguage}
            supportedLanguages={SUPPORTED_LANGUAGES}
            userProfile={userProfile}
            teacherAccessPasses={teacherAccessPasses}
            onRequireTeacherPayment={requestTeacherPayment}
            onStartLessonWithTeacher={handleStartLessonWithTeacher}
            onBookTeacherSession={handleBookTeacherSession}
            onCancelBooking={handleCancelTeacherBooking}
            onSubmitTeacherApplication={handleSubmitTeacherApplication}
            onSendApplicationViaGmail={handleSendTeacherApplicationViaGmail}
          />
        )}

        {/* Inside a Specific Language Chat Room or 1-on-1 Personal Teacher Classroom */}
        {activeTab === 'chat-room' && isInsideRoom && (() => {
          const isTeacherRoom =
            currentRoom.roomKind === 'teacher-classroom' ||
            isTeacherClassroomRoomId(currentRoom.id);
          const lockedTeacher = isTeacherRoom ? resolveTeacherForRoomId(currentRoom.id) : undefined;
          const lockedTeacherId = isTeacherRoom
            ? lockedTeacher?.id ||
              extractTeacherIdFromRoomId(
                currentRoom.id,
                personalTeachers.map((pt) => pt.id)
              )
            : null;
          const isTeacherRoomBlocked =
            isTeacherRoom && !hasActiveAccessForTeacher(teacherAccessPasses, lockedTeacherId);

          if (isTeacherRoomBlocked) {
            const teacherName = lockedTeacher?.name || currentRoom.host?.name || 'this teacher';
            return (
              <div className="max-w-lg mx-auto px-4 py-16">
                <div className="rounded-xl bg-white dark:bg-[#161D27] border border-slate-200 dark:border-[#293342] p-6 text-center space-y-4 shadow-sm">
                  <div className="w-12 h-12 mx-auto rounded-xl bg-[#6485F5]/15 border border-[#6485F5]/30 flex items-center justify-center text-[#6485F5]">
                    <Lock className="w-6 h-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-[#F0F2F5]">
                      {t('teachers.payModalTitle', userProfile.nativeLanguage)}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-[#9BA6B2] leading-relaxed">
                      {t('teachers.payModalContext', userProfile.nativeLanguage, { name: teacherName })}
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsInsideRoom(false);
                        setActiveTab('teachers');
                        try {
                          window.history.replaceState({}, '', buildUrlWithParams({ tab: 'teachers' }));
                        } catch {}
                      }}
                      className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-[#1B2430] hover:bg-slate-200 dark:hover:bg-[#232F3F] border border-slate-300 dark:border-[#293342] text-xs font-medium text-slate-800 dark:text-[#F0F2F5] transition-colors cursor-pointer"
                    >
                      {t('common.cancel', userProfile.nativeLanguage)}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        requestTeacherPayment({
                          type: 'enter-room',
                          roomId: currentRoom.id,
                          teacher: lockedTeacher
                        })
                      }
                      className="px-4 py-2 rounded-lg bg-[#6485F5] hover:bg-[#7593F7] text-white font-semibold text-xs border border-[#6485F5]/40 transition-colors cursor-pointer"
                    >
                      {t('teachers.passUnlockBtn', userProfile.nativeLanguage).replace(
                        /₹999/g,
                        `₹${getTeacherMonthlyPriceInr(lockedTeacherId)}`
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          return (
            <WebRTCRoom
              currentRoom={currentRoom}
              roomsList={roomsList}
              userProfile={userProfile}
              onSelectRoom={handleSelectRoom}
              selectedLanguage={selectedLanguage}
              onSaveToVocabDeck={handleSaveToVocabDeck}
              onCorrectionReceived={handleAnalysisCorrection}
              initialChatOpen={initialChatOpen}
              autoStartMediaMode={autoStartMediaMode}
              audioNotificationsEnabled={audioNotificationsEnabled}
              onTeacherPassRequired={(teacherId) => {
                const matched =
                  (teacherId && personalTeachers.find((pt) => pt.id === teacherId)) ||
                  resolveTeacherForRoomId(currentRoom.id);
                setIsInsideRoom(false);
                setActiveTab('teachers');
                requestTeacherPayment({
                  type: 'enter-room',
                  roomId: currentRoom.id,
                  teacher: matched
                });
              }}
              onBackToRooms={() => {
                setIsInsideRoom(false);
                try {
                  window.history.replaceState({}, '', buildUrlWithParams({ tab: 'chat-room' }));
                } catch {}
              }}
              onRemovedFromRoom={(message) => {
                setIsInsideRoom(false);
                try {
                  window.history.replaceState({}, '', buildUrlWithParams({ tab: 'chat-room' }));
                } catch {}
                showToast(message);
              }}
            />
          );
        })()}

        {(activeTab === 'language-lab' || activeTab === 'ai-drills' || activeTab === 'grammar-lab') && (
          <LanguageLab
            key={`${activeTab}_${labSubTab}_${selectedLanguage.code}`}
            defaultSubTab={
              activeTab === 'ai-drills'
                ? 'practice-drills'
                : activeTab === 'grammar-lab'
                  ? 'analyzer'
                  : labSubTab
            }
            onSubTabChange={(nextSub) => {
              setLabSubTab(nextSub);
              if (nextSub === 'practice-drills') {
                setActiveTab('ai-drills');
              } else if (nextSub === 'analyzer') {
                setActiveTab('grammar-lab');
              } else {
                setActiveTab('language-lab');
              }
            }}
            selectedLanguage={selectedLanguage}
            onSaveToVocabDeck={handleSaveToVocabDeck}
            onAnalysisCorrection={handleAnalysisCorrection}
            onPronunciationEvaluated={handlePronunciationEvaluated}
            userProfile={userProfile}
            userStreak={userProfile.streak}
            onDrillCompleted={handleDrillCompleted}
            onOpenStreakModal={() => setIsStreakModalOpen(true)}
          />
        )}

        {activeTab === 'vocab-deck' && (
          <VocabularyDeck
            vocabulary={vocabulary}
            defaultLanguage={selectedLanguage.name}
            nativeLanguage={userProfile.nativeLanguage}
            onToggleMastered={handleToggleMastered}
            onDeleteWord={handleDeleteWord}
            onAddWord={handleSaveToVocabDeck}
          />
        )}

        {(activeTab === 'events-calendar' || activeTab === 'events-games') && (
          <EventCalendarView
            selectedLanguage={selectedLanguage}
            supportedLanguages={SUPPORTED_LANGUAGES}
            userProfile={userProfile}
            events={calendarEvents}
            teacherBookings={teacherBookings}
            onEventsChange={(updated) => {
              setCalendarEvents(updated);
              saveStoredCalendarEvents(updated);
            }}
            onDismissBookingEvent={(eventId) => {
              setDismissedBookingCalendarIds((prev) => {
                const next = prev.includes(eventId) ? prev : [...prev, eventId];
                persistDismissedBookingCalendarIds(next);
                return next;
              });
            }}
            browserPermission={browserNotificationPermission}
            onBrowserPermissionChange={setBrowserNotificationPermission}
            onJoinRoom={handleJoinCalendarEventRoom}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'gmail' && (
          <GmailWorkspaceView
            userProfile={userProfile}
            selectedLanguage={selectedLanguage}
            currentRoom={currentRoom}
            onSaveToVocabDeck={handleSaveToVocabDeck}
          />
        )}

        {activeTab === 'tasks' && (
          <GoogleTasksView
            userProfile={userProfile}
            selectedLanguage={selectedLanguage}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            userProfile={userProfile}
            sessionToken={authSessionToken}
            onSessionTokenIssued={setAuthSessionToken}
            onSwitchToVerifiedAccount={handleLoginSuccess}
            theme={theme}
            onChangeTheme={handleChangeTheme}
            audioNotificationsEnabled={audioNotificationsEnabled}
            onChangeAudioNotifications={handleChangeAudioNotifications}
            onUpdateProfile={handleUpdateProfile}
            onCheckInStreak={handleCheckInToday}
            onLogout={handleLogout}
            onEnterRoom={() => {
              if (
                currentRoom.roomKind === 'teacher-classroom' ||
                isTeacherClassroomRoomId(currentRoom.id)
              ) {
                const targetTeacher = resolveTeacherForRoomId(currentRoom.id);
                const targetTeacherId =
                  targetTeacher?.id ||
                  extractTeacherIdFromRoomId(
                    currentRoom.id,
                    personalTeachers.map((pt) => pt.id)
                  );
                if (!hasActiveAccessForTeacher(teacherAccessPasses, targetTeacherId)) {
                  requestTeacherPayment({
                    type: 'enter-room',
                    roomId: currentRoom.id,
                    teacher: targetTeacher
                  });
                  return;
                }
              }
              setInitialChatOpen(false);
              setActiveTab('chat-room');
              setIsInsideRoom(true);
            }}
          />
        )}
        </Suspense>
      </main>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-20 z-50 flex items-center gap-2 bg-white dark:bg-[#0E1422] text-slate-900 dark:text-[#F1F4FA] text-xs font-medium px-3.5 py-2.5 rounded-lg shadow-lg dark:shadow-[0_12px_32px_-8px_rgba(0,0,0,0.8)] border border-slate-200 dark:border-[#283450]">
          <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-[#8B97EE]" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
