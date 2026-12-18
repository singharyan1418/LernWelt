import { CEFRLevel, LanguageInfo, UserProfile } from '../types';
import { INITIAL_USER_PROFILE, SUPPORTED_LANGUAGES } from '../data/mockData';
import { createInitialsAvatarDataUri } from '../data/teacherData';
import { PersistedLearningStats, sanitizeToRealStatsProfile } from './learningStatsService';
import { normalizeNativeLanguage, persistStoredNativeLanguage } from './uiLocalization';

export function buildUserProfileFromVerifiedAccount(
  verified: any,
  options?: {
    fallbackLang?: LanguageInfo;
    fallbackLevel?: CEFRLevel;
    fallbackNativeLanguage?: string;
    fallbackCountry?: string;
    fallbackPhotoUrl?: string;
  }
): { profile: UserProfile; resolvedLang: LanguageInfo } {
  const defaultLang = options?.fallbackLang || SUPPORTED_LANGUAGES[1] || SUPPORTED_LANGUAGES[0];
  const fallbackLevel = options?.fallbackLevel || 'B1';

  const firstStoredTarget =
    Array.isArray(verified.targetLanguages) && verified.targetLanguages.length > 0
      ? verified.targetLanguages[0]
      : null;

  const resolvedLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === verified.targetLanguageCode) ||
    (firstStoredTarget
      ? SUPPORTED_LANGUAGES.find(
          (l) => l.name.toLowerCase() === String(firstStoredTarget.language).toLowerCase()
        )
      : undefined) ||
    defaultLang;

  const resolvedTargets =
    Array.isArray(verified.targetLanguages) && verified.targetLanguages.length > 0
      ? verified.targetLanguages
      : [
          {
            language: resolvedLang.name,
            level: (verified.level as CEFRLevel) || fallbackLevel,
            goal: 'Conversational Fluency & Verified Exchange'
          }
        ];

  const rawStats = verified.learningStats as PersistedLearningStats | undefined;
  const savedVocab = Array.isArray(rawStats?.vocabulary) ? rawStats.vocabulary : [];
  const resolvedNative =
    verified.nativeLanguage ||
    (options?.fallbackNativeLanguage ? normalizeNativeLanguage(options.fallbackNativeLanguage.trim()) : '') ||
    INITIAL_USER_PROFILE.nativeLanguage;
  persistStoredNativeLanguage(resolvedNative);

  const browserTz =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : INITIAL_USER_PROFILE.timezone;

  const baseProfile: UserProfile = {
    ...INITIAL_USER_PROFILE,
    id: verified.userId,
    name: verified.name,
    email: verified.email,
    nativeLanguage: resolvedNative,
    bio: verified.bio !== undefined ? verified.bio : INITIAL_USER_PROFILE.bio,
    country: verified.country || options?.fallbackCountry?.trim() || INITIAL_USER_PROFILE.country,
    timezone: verified.timezone || browserTz || INITIAL_USER_PROFILE.timezone,
    avatarUrl:
      verified.avatarUrl ||
      options?.fallbackPhotoUrl ||
      createInitialsAvatarDataUri(verified.name, '#4f46e5'),
    isVerified: true,
    verifiedId: verified.verifiedId,
    verifiedAt: verified.verifiedAt,
    targetLanguages: resolvedTargets,
    ...(rawStats && rawStats.statsSource === 'real'
      ? {
          streak: rawStats.streak,
          streakDays: rawStats.streak?.streakDays ?? 0,
          totalPracticeSeconds: rawStats.totalPracticeSeconds ?? 0,
          totalPracticeMinutes: rawStats.totalPracticeMinutes ?? 0,
          correctionsReceived: rawStats.correctionsReceived ?? 0,
          wordsLearned: savedVocab.length,
          statsSource: 'real' as const
        }
      : {
          statsSource: undefined
        })
  };

  const profile = sanitizeToRealStatsProfile(baseProfile, savedVocab);
  return { profile, resolvedLang };
}
