import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimStreakReward,
  evaluateStreakRewards,
  setFeaturedStreakReward,
  STREAK_REWARD_DEFINITIONS,
  syncStreakRewards
} from './streakRewardsService';
import {
  generateRealWeeklyHistory,
  initializeRealUserStreak,
  performDailyCheckIn,
  recordDrillCompletion
} from './streakService';
import { accumulateRealPracticeSeconds } from './learningStatsService';
import { UserProfile } from '../types';

test('STREAK_REWARD_DEFINITIONS defines 7, 30, and 100-day digital badge tiers', () => {
  assert.deepEqual(
    STREAK_REWARD_DEFINITIONS.map((d) => d.daysRequired),
    [7, 30, 100]
  );
});

test('evaluateStreakRewards reports accurate locked progress at 0, 4, 29, and 99 days', () => {
  const atZero = evaluateStreakRewards({ streakDays: 0, bestStreak: 0 });
  assert.equal(atZero.unlockedCount, 0);
  assert.equal(atZero.totalCount, 3);
  assert.equal(atZero.nextReward?.daysRequired, 7);
  assert.equal(atZero.badges[0].progressPercent, 0);
  assert.equal(atZero.badges[0].daysRemaining, 7);

  const atFour = evaluateStreakRewards({ streakDays: 4, bestStreak: 4 });
  assert.equal(atFour.unlockedCount, 0);
  assert.equal(atFour.badges[0].currentProgressDays, 4);
  assert.equal(atFour.badges[0].progressPercent, 57);
  assert.equal(atFour.badges[0].daysRemaining, 3);
  assert.equal(atFour.badges[1].daysRemaining, 26);
  assert.equal(atFour.badges[2].daysRemaining, 96);

  const atTwentyNine = evaluateStreakRewards({ streakDays: 29, bestStreak: 29 });
  assert.equal(atTwentyNine.unlockedCount, 1);
  assert.equal(atTwentyNine.badges[0].unlocked, true);
  assert.equal(atTwentyNine.badges[1].unlocked, false);
  assert.equal(atTwentyNine.badges[1].daysRemaining, 1);
  assert.equal(atTwentyNine.nextReward?.daysRequired, 30);
});

test('syncStreakRewards permanently preserves unlocked badges via bestStreak even if current streak resets', () => {
  const synced = syncStreakRewards({
    streakDays: 2,
    bestStreak: 35,
    nowMs: 1700000000000
  });

  assert.deepEqual(
    synced.unlockedRewards.map((r) => r.daysRequired),
    [7, 30]
  );
  assert.equal(synced.unlockedRewards[0].unlockedAt, 1700000000000);
  assert.equal(synced.unlockedRewards[1].claimed, false);
});

test('unlocks 7, 30, and 100-day badges automatically when crossing thresholds via check-in, drills, and practice', () => {
  // 1) Check-in crossing 6 -> 7 days
  const base6 = initializeRealUserStreak(
    { streakDays: 6, bestStreak: 6, lastCheckInDate: '2026-11-26', todayCompleted: false },
    new Date('2026-11-27T10:00:00')
  );
  assert.equal(evaluateStreakRewards(base6).unlockedCount, 0);
  const after7 = performDailyCheckIn(base6, new Date('2026-11-27T10:00:00'));
  assert.equal(after7.streakDays, 7);
  const eval7 = evaluateStreakRewards(after7);
  assert.equal(eval7.unlockedCount, 1);
  assert.equal(eval7.badges[0].id, 'streak-reward-7');
  assert.equal(eval7.badges[0].unlocked, true);

  // 2) Drill completion crossing 29 -> 30 days
  const drillDay = new Date('2026-11-27T10:00:00');
  const base29 = initializeRealUserStreak(
    {
      streakDays: 29,
      bestStreak: 29,
      lastCheckInDate: '2026-11-26',
      todayCompleted: false,
      todayDrillsCompleted: 4,
      dailyDrillGoal: 5,
      weeklyHistory: generateRealWeeklyHistory([], drillDay, false, 0, 0)
    },
    drillDay
  );
  const afterDrill30 = recordDrillCompletion(base29, 25, 0, drillDay);
  assert.equal(afterDrill30.streak.streakDays, 30);
  const eval30 = evaluateStreakRewards(afterDrill30.streak);
  assert.equal(eval30.unlockedCount, 2);
  assert.equal(eval30.badges[1].id, 'streak-reward-30');
  assert.equal(eval30.badges[1].unlocked, true);

  // 3) Real practice seconds crossing 99 -> 100 days (30m goal)
  const base99 = initializeRealUserStreak(
    {
      streakDays: 99,
      bestStreak: 99,
      lastCheckInDate: '2026-11-26',
      todayCompleted: false,
      todayMinutes: 0,
      todaySeconds: 0,
      dailyGoalMinutes: 30
    },
    new Date('2026-11-27T10:00:00')
  );
  const profile99: UserProfile = {
    id: 'u-1',
    name: 'Tester',
    email: 'tester@example.com',
    avatarUrl: '',
    nativeLanguage: 'English',
    targetLanguages: [{ language: 'German', level: 'B1', goal: 'Fluency' }],
    bio: '',
    country: 'DE',
    timezone: 'UTC',
    interests: [],
    streakDays: 99,
    streak: base99,
    totalPracticeMinutes: 0,
    totalPracticeSeconds: 0,
    wordsLearned: 0,
    correctionsReceived: 0,
    statsSource: 'real',
    isOnline: true,
    cameraReady: false
  };
  const updated100 = accumulateRealPracticeSeconds(profile99, 1800, new Date('2026-11-27T10:00:00'));
  assert.equal(updated100.streakDays, 100);
  const eval100 = evaluateStreakRewards(updated100.streak!);
  assert.equal(eval100.unlockedCount, 3);
  assert.equal(eval100.badges[2].id, 'streak-reward-100');
  assert.equal(eval100.badges[2].unlocked, true);
  assert.equal(eval100.nextReward, null);
});

test('claimStreakReward awards milestone XP once idempotently and rejects locked badges', () => {
  const streak5 = initializeRealUserStreak(
    { streakDays: 5, bestStreak: 5, totalXp: 100, lastCheckInDate: '2026-11-27', todayCompleted: true },
    new Date('2026-11-27T10:00:00')
  );
  const lockedAttempt = claimStreakReward(streak5, 'streak-reward-7', 1700000000100);
  assert.equal(lockedAttempt.claimedNow, false);
  assert.equal(lockedAttempt.xpAwarded, 0);
  assert.equal(lockedAttempt.streak.totalXp, 100);

  const streak30 = initializeRealUserStreak(
    { streakDays: 30, bestStreak: 30, totalXp: 500, lastCheckInDate: '2026-11-27', todayCompleted: true },
    new Date('2026-11-27T10:00:00')
  );
  const firstClaim = claimStreakReward(streak30, 'streak-reward-30', 1700000000200);
  assert.equal(firstClaim.claimedNow, true);
  assert.equal(firstClaim.xpAwarded, 1000);
  assert.equal(firstClaim.streak.totalXp, 1500);
  assert.equal(firstClaim.streak.featuredRewardId, 'streak-reward-30');

  // Repeat claim must be a strict no-op
  const duplicateClaim = claimStreakReward(firstClaim.streak, 'streak-reward-30', 1700000000300);
  assert.equal(duplicateClaim.claimedNow, false);
  assert.equal(duplicateClaim.xpAwarded, 0);
  assert.equal(duplicateClaim.streak.totalXp, 1500);
});

test('setFeaturedStreakReward pins and unpins only unlocked badges', () => {
  const streak10 = initializeRealUserStreak(
    { streakDays: 10, bestStreak: 10, lastCheckInDate: '2026-11-27', todayCompleted: true },
    new Date('2026-11-27T10:00:00')
  );

  // Cannot feature locked 100-day badge
  const invalidPin = setFeaturedStreakReward(streak10, 'streak-reward-100');
  assert.equal(invalidPin.featuredRewardId, null);

  // Can feature unlocked 7-day badge
  const pinned7 = setFeaturedStreakReward(streak10, 'streak-reward-7');
  assert.equal(pinned7.featuredRewardId, 'streak-reward-7');
  assert.equal(evaluateStreakRewards(pinned7).featuredReward?.id, 'streak-reward-7');

  // Can unpin back to null
  const unpinned = setFeaturedStreakReward(pinned7, null);
  assert.equal(unpinned.featuredRewardId, null);
  assert.equal(evaluateStreakRewards(unpinned).featuredReward, null);
});
