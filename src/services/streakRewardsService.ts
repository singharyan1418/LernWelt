import { StreakRewardId, StreakRewardRecord, StreakRewardTier, UserStreak } from '../types';

export interface StreakRewardDefinition {
  id: StreakRewardId;
  daysRequired: 7 | 30 | 100;
  tier: StreakRewardTier;
  tierLabel: string;
  title: string;
  badgeSubtitle: string;
  description: string;
  perkLabel: string;
  bonusXp: number;
}

export const STREAK_REWARD_DEFINITIONS: StreakRewardDefinition[] = [
  {
    id: 'streak-reward-7',
    daysRequired: 7,
    tier: 'bronze',
    tierLabel: 'Tier I · 7-Day Streak',
    title: '7-Day Habit Emblem',
    badgeSubtitle: 'Bronze Flame Medallion',
    description:
      'Practice consistently for 7 consecutive days to forge your Bronze Flame badge and unlock a Streak Freeze shield.',
    perkLabel: '+250 XP & 1 Streak Freeze',
    bonusXp: 250
  },
  {
    id: 'streak-reward-30',
    daysRequired: 30,
    tier: 'gold',
    tierLabel: 'Tier II · 30-Day Streak',
    title: '30-Day Fluency Crest',
    badgeSubtitle: 'Golden Laurel Crest',
    description:
      'Sustain a 30-day learning streak to earn the Golden Laurel Crest and activate the 2.0x XP multiplier.',
    perkLabel: '+1,000 XP & 2.0x Multiplier',
    bonusXp: 1000
  },
  {
    id: 'streak-reward-100',
    daysRequired: 100,
    tier: 'diamond',
    tierLabel: 'Tier III · 100-Day Streak',
    title: '100-Day Polyglot Crown',
    badgeSubtitle: 'Grandmaster Crown Seal',
    description:
      'Achieve 100 days of unbroken daily mastery to unlock the Grandmaster Crown badge and Immortal status.',
    perkLabel: '+5,000 XP & Immortal Seal',
    bonusXp: 5000
  }
];

export interface EvaluatedStreakReward extends StreakRewardDefinition {
  unlocked: boolean;
  claimed: boolean;
  unlockedAt: number | null;
  claimedAt: number | null;
  isFeatured: boolean;
  effectiveStreakDays: number;
  currentProgressDays: number;
  progressPercent: number;
  daysRemaining: number;
}

export interface StreakRewardsEvaluation {
  badges: EvaluatedStreakReward[];
  unlockedCount: number;
  claimedCount: number;
  unclaimedCount: number;
  totalCount: number;
  effectiveStreakDays: number;
  nextReward: EvaluatedStreakReward | null;
  featuredReward: EvaluatedStreakReward | null;
}

const VALID_REWARD_IDS = new Set<StreakRewardId>(
  STREAK_REWARD_DEFINITIONS.map((def) => def.id)
);

export function getEffectiveStreakDays(
  streakDays: number = 0,
  bestStreak: number = 0
): number {
  const safeCurrent = Number.isFinite(streakDays) ? Math.max(0, Math.floor(streakDays)) : 0;
  const safeBest = Number.isFinite(bestStreak) ? Math.max(0, Math.floor(bestStreak)) : 0;
  return Math.max(safeCurrent, safeBest);
}

/**
 * Synchronizes unlocked digital badge records against current and best streak counts.
 * Once a 7, 30, or 100-day achievement is unlocked, it remains permanently earned and preserves
 * its original unlock timestamp and claim status.
 */
export function syncStreakRewards(params: {
  streakDays?: number;
  bestStreak?: number;
  existingRewards?: StreakRewardRecord[];
  featuredRewardId?: StreakRewardId | null;
  nowMs?: number;
}): {
  unlockedRewards: StreakRewardRecord[];
  featuredRewardId: StreakRewardId | null;
  newlyUnlockedIds: StreakRewardId[];
} {
  const now = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs)
    ? params.nowMs
    : Date.now();
  const effectiveDays = getEffectiveStreakDays(params.streakDays, params.bestStreak);

  const existingMap = new Map<StreakRewardId, StreakRewardRecord>();
  if (Array.isArray(params.existingRewards)) {
    for (const item of params.existingRewards) {
      if (item && VALID_REWARD_IDS.has(item.id)) {
        existingMap.set(item.id, item);
      }
    }
  }

  const unlockedRewards: StreakRewardRecord[] = [];
  const newlyUnlockedIds: StreakRewardId[] = [];

  for (const def of STREAK_REWARD_DEFINITIONS) {
    const prev = existingMap.get(def.id);
    if (prev) {
      unlockedRewards.push({
        id: def.id,
        daysRequired: def.daysRequired,
        unlockedAt: typeof prev.unlockedAt === 'number' && prev.unlockedAt > 0 ? prev.unlockedAt : now,
        claimed: Boolean(prev.claimed),
        ...(typeof prev.claimedAt === 'number' && prev.claimedAt > 0
          ? { claimedAt: prev.claimedAt }
          : {})
      });
    } else if (effectiveDays >= def.daysRequired) {
      unlockedRewards.push({
        id: def.id,
        daysRequired: def.daysRequired,
        unlockedAt: now,
        claimed: false
      });
      newlyUnlockedIds.push(def.id);
    }
  }

  const unlockedSet = new Set(unlockedRewards.map((r) => r.id));
  const requestedFeatured = params.featuredRewardId;
  const featuredRewardId: StreakRewardId | null =
    requestedFeatured && unlockedSet.has(requestedFeatured) ? requestedFeatured : null;

  return {
    unlockedRewards,
    featuredRewardId,
    newlyUnlockedIds
  };
}

export function evaluateStreakRewards(
  streak: Pick<UserStreak, 'streakDays' | 'bestStreak' | 'unlockedRewards' | 'featuredRewardId'>
): StreakRewardsEvaluation {
  const effectiveStreakDays = getEffectiveStreakDays(streak.streakDays, streak.bestStreak);
  const recordMap = new Map<StreakRewardId, StreakRewardRecord>();
  if (Array.isArray(streak.unlockedRewards)) {
    for (const rec of streak.unlockedRewards) {
      if (rec && VALID_REWARD_IDS.has(rec.id)) {
        recordMap.set(rec.id, rec);
      }
    }
  }

  const badges: EvaluatedStreakReward[] = STREAK_REWARD_DEFINITIONS.map((def) => {
    const record = recordMap.get(def.id);
    const unlocked = Boolean(record) || effectiveStreakDays >= def.daysRequired;
    const claimed = Boolean(record?.claimed);
    const currentProgressDays = unlocked
      ? def.daysRequired
      : Math.min(def.daysRequired, effectiveStreakDays);
    const progressPercent = unlocked
      ? 100
      : Math.min(100, Math.max(0, Math.round((effectiveStreakDays / def.daysRequired) * 100)));
    const daysRemaining = unlocked ? 0 : Math.max(0, def.daysRequired - effectiveStreakDays);

    return {
      ...def,
      unlocked,
      claimed,
      unlockedAt: unlocked ? (record?.unlockedAt ?? null) : null,
      claimedAt: claimed ? (record?.claimedAt ?? null) : null,
      isFeatured: unlocked && streak.featuredRewardId === def.id,
      effectiveStreakDays,
      currentProgressDays,
      progressPercent,
      daysRemaining
    };
  });

  const unlockedCount = badges.filter((b) => b.unlocked).length;
  const claimedCount = badges.filter((b) => b.claimed).length;
  const unclaimedCount = badges.filter((b) => b.unlocked && !b.claimed).length;
  const nextReward = badges.find((b) => !b.unlocked) || null;
  const featuredReward = badges.find((b) => b.isFeatured) || null;

  return {
    badges,
    unlockedCount,
    claimedCount,
    unclaimedCount,
    totalCount: badges.length,
    effectiveStreakDays,
    nextReward,
    featuredReward
  };
}

export function claimStreakReward(
  current: UserStreak,
  rewardId: StreakRewardId,
  nowMs?: number
): {
  streak: UserStreak;
  claimedNow: boolean;
  xpAwarded: number;
  reward: StreakRewardDefinition | null;
} {
  const def = STREAK_REWARD_DEFINITIONS.find((d) => d.id === rewardId) || null;
  if (!def) {
    return { streak: current, claimedNow: false, xpAwarded: 0, reward: null };
  }

  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const synced = syncStreakRewards({
    streakDays: current.streakDays,
    bestStreak: current.bestStreak,
    existingRewards: current.unlockedRewards,
    featuredRewardId: current.featuredRewardId,
    nowMs: now
  });

  const targetRecord = synced.unlockedRewards.find((r) => r.id === rewardId);
  if (!targetRecord || targetRecord.claimed) {
    return {
      streak: {
        ...current,
        unlockedRewards: synced.unlockedRewards,
        featuredRewardId: synced.featuredRewardId
      },
      claimedNow: false,
      xpAwarded: 0,
      reward: def
    };
  }

  const updatedRewards: StreakRewardRecord[] = synced.unlockedRewards.map((r) =>
    r.id === rewardId
      ? { ...r, claimed: true, claimedAt: now }
      : r
  );

  const nextFeatured = synced.featuredRewardId ?? rewardId;

  return {
    streak: {
      ...current,
      totalXp: Math.max(0, (current.totalXp || 0) + def.bonusXp),
      unlockedRewards: updatedRewards,
      featuredRewardId: nextFeatured
    },
    claimedNow: true,
    xpAwarded: def.bonusXp,
    reward: def
  };
}

export function setFeaturedStreakReward(
  current: UserStreak,
  rewardId: StreakRewardId | null
): UserStreak {
  const synced = syncStreakRewards({
    streakDays: current.streakDays,
    bestStreak: current.bestStreak,
    existingRewards: current.unlockedRewards,
    featuredRewardId: current.featuredRewardId
  });

  if (rewardId === null) {
    return {
      ...current,
      unlockedRewards: synced.unlockedRewards,
      featuredRewardId: null
    };
  }

  const isUnlocked = synced.unlockedRewards.some((r) => r.id === rewardId);
  if (!isUnlocked) {
    return {
      ...current,
      unlockedRewards: synced.unlockedRewards,
      featuredRewardId: synced.featuredRewardId
    };
  }

  return {
    ...current,
    unlockedRewards: synced.unlockedRewards,
    featuredRewardId: rewardId
  };
}
