import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, Lock, Pin, Sparkles, X } from 'lucide-react';
import { StreakRewardId } from '../../types';
import {
  EvaluatedStreakReward,
  StreakRewardsEvaluation
} from '../../services/streakRewardsService';
import { getHtmlLangCode, localizeStreakReward, t } from '../../services/uiLocalization';
import { StreakRewardBadgeEmblem } from './StreakRewardBadgeEmblem';

interface StreakRewardsSectionProps {
  evaluation: StreakRewardsEvaluation;
  uiLang: string;
  onClaimReward: (rewardId: StreakRewardId) => void;
  onToggleFeatured: (rewardId: StreakRewardId) => void;
}

export const StreakRewardsSection: React.FC<StreakRewardsSectionProps> = ({
  evaluation,
  uiLang,
  onClaimReward,
  onToggleFeatured
}) => {
  const [selectedBadgeId, setSelectedBadgeId] = useState<StreakRewardId | null>(null);
  const langCode = getHtmlLangCode(uiLang);

  const selectedBadge: EvaluatedStreakReward | null =
    selectedBadgeId
      ? evaluation.badges.find((b) => b.id === selectedBadgeId) || null
      : null;

  useEffect(() => {
    if (!selectedBadgeId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedBadgeId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedBadgeId]);

  const formatUnlockDate = (ts: number | null) => {
    if (!ts) return '';
    try {
      return new Intl.DateTimeFormat(langCode === 'de' ? 'de-DE' : 'en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      }).format(new Date(ts));
    } catch {
      return '';
    }
  };

  const localizedNext = evaluation.nextReward
    ? localizeStreakReward(
        evaluation.nextReward.daysRequired,
        {
          tierLabel: evaluation.nextReward.tierLabel,
          title: evaluation.nextReward.title,
          badgeSubtitle: evaluation.nextReward.badgeSubtitle,
          description: evaluation.nextReward.description,
          perkLabel: evaluation.nextReward.perkLabel
        },
        uiLang
      )
    : null;

  return (
    <section
      aria-labelledby="streak-rewards-heading"
      data-testid="streak-rewards-section"
      className="bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-[#1D263B] rounded-xl p-6 sm:p-7 space-y-5 shadow-xs dark:shadow-none"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#1D263B]">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-500/12 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <h2
              id="streak-rewards-heading"
              className="text-base sm:text-lg font-bold text-slate-900 dark:text-[#F1F4FA] tracking-tight"
            >
              {t('profile.streakRewardsTitle', uiLang)}
            </h2>
            <p className="text-xs text-slate-600 dark:text-[#8E99B2] mt-0.5">
              {t('profile.streakRewardsSubtitle', uiLang)}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:items-end gap-0.5 text-xs text-slate-600 dark:text-[#8E99B2] tabular-nums shrink-0">
          <span
            data-testid="streak-rewards-summary-count"
            className="font-semibold text-slate-900 dark:text-[#F1F4FA]"
          >
            {t('profile.streakRewardsEarnedCount', uiLang, {
              unlocked: evaluation.unlockedCount,
              total: evaluation.totalCount
            })}
          </span>
          <span>
            {evaluation.nextReward && localizedNext
              ? t('profile.rewardNextGoal', uiLang, {
                  title: localizedNext.title,
                  remaining: evaluation.nextReward.daysRemaining
                })
              : t('profile.rewardAllUnlocked', uiLang)}
          </span>
        </div>
      </div>

      {/* 3-Column Digital Achievement Grid (7, 30, 100 Days) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {evaluation.badges.map((badge) => {
          const loc = localizeStreakReward(
            badge.daysRequired,
            {
              tierLabel: badge.tierLabel,
              title: badge.title,
              badgeSubtitle: badge.badgeSubtitle,
              description: badge.description,
              perkLabel: badge.perkLabel
            },
            uiLang
          );

          const tierSurfaceClass = badge.unlocked
            ? badge.tier === 'bronze'
              ? 'bg-amber-50/70 dark:bg-amber-500/[0.06] border-amber-300 dark:border-amber-500/35'
              : badge.tier === 'gold'
                ? 'bg-yellow-50/70 dark:bg-yellow-500/[0.06] border-yellow-300 dark:border-yellow-500/35'
                : 'bg-indigo-50/70 dark:bg-indigo-500/[0.08] border-indigo-300 dark:border-indigo-400/40'
            : 'bg-slate-50/80 dark:bg-[#090E18] border-slate-200 dark:border-[#1D263B]';

          const progressBarClass = badge.unlocked
            ? badge.tier === 'bronze'
              ? 'bg-amber-500'
              : badge.tier === 'gold'
                ? 'bg-yellow-500'
                : 'bg-indigo-500'
            : 'bg-[#5C6AE0]';

          return (
            <article
              key={badge.id}
              data-testid={`streak-reward-card-${badge.daysRequired}`}
              data-unlocked={badge.unlocked ? 'true' : 'false'}
              className={`rounded-xl border p-5 flex flex-col justify-between gap-4 transition-colors ${tierSurfaceClass}`}
            >
              <div className="space-y-4">
                {/* Emblem + Status row */}
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedBadgeId(badge.id)}
                    aria-label={`${loc.title} — ${t('profile.rewardInspectBtn', uiLang)}`}
                    className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5C6AE0] transition-transform hover:scale-[1.03] cursor-pointer"
                  >
                    <StreakRewardBadgeEmblem
                      tier={badge.tier}
                      daysRequired={badge.daysRequired}
                      unlocked={badge.unlocked}
                      size="md"
                    />
                  </button>

                  <div className="text-right space-y-1">
                    <div className="text-[11px] font-medium text-slate-600 dark:text-[#8E99B2]">
                      {loc.tierLabel}
                    </div>
                    {badge.unlocked ? (
                      <div className="inline-flex items-center justify-end gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('profile.rewardUnlocked', uiLang)}</span>
                      </div>
                    ) : (
                      <div className="inline-flex items-center justify-end gap-1 text-xs font-medium text-slate-500 dark:text-[#64708A]">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('profile.rewardLocked', uiLang)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Title, Subtitle & Description */}
                <div className="space-y-1.5">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-[#F1F4FA] tracking-tight">
                    {loc.title}
                  </h3>
                  <div className="text-xs font-medium text-slate-700 dark:text-[#C6CEE0]">
                    {loc.badgeSubtitle} · <span className="text-amber-700 dark:text-amber-300">{loc.perkLabel}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#8E99B2] leading-relaxed">
                    {loc.description}
                  </p>
                </div>
              </div>

              {/* Progress + Actions */}
              <div className="space-y-3 pt-3 border-t border-slate-200/80 dark:border-[#1D263B]">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] tabular-nums">
                    <span className="font-mono font-semibold text-slate-700 dark:text-[#C6CEE0]">
                      {t('profile.rewardDaysProgress', uiLang, {
                        done: badge.currentProgressDays,
                        goal: badge.daysRequired
                      })}
                    </span>
                    <span className="text-slate-600 dark:text-[#8E99B2]">
                      {badge.unlocked
                        ? badge.unlockedAt
                          ? t('profile.rewardUnlockedOn', uiLang, {
                              date: formatUnlockDate(badge.unlockedAt)
                            })
                          : '100%'
                        : t('profile.rewardDaysRemaining', uiLang, {
                            remaining: badge.daysRemaining
                          })}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 dark:bg-[#141C2E] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${progressBarClass}`}
                      style={{ width: `${badge.progressPercent}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  {badge.unlocked && !badge.claimed && (
                    <button
                      type="button"
                      data-testid={`claim-streak-reward-${badge.daysRequired}`}
                      onClick={() => onClaimReward(badge.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#5C6AE0] hover:bg-[#6A77E8] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {t('profile.rewardClaimXp', uiLang, { xp: badge.bonusXp })}
                      </span>
                    </button>
                  )}

                  {badge.unlocked && badge.claimed && (
                    <button
                      type="button"
                      data-testid={`feature-streak-reward-${badge.daysRequired}`}
                      aria-pressed={badge.isFeatured}
                      onClick={() => onToggleFeatured(badge.id)}
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        badge.isFeatured
                          ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                          : 'bg-white dark:bg-[#141C2E] border-slate-300 dark:border-[#283450] text-slate-800 dark:text-[#C6CEE0] hover:bg-slate-100 dark:hover:bg-[#1B253B]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                      <span>
                        {badge.isFeatured
                          ? t('profile.rewardFeaturedActive', uiLang)
                          : t('profile.rewardFeatureBtn', uiLang)}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid={`inspect-streak-reward-${badge.daysRequired}`}
                    onClick={() => setSelectedBadgeId(badge.id)}
                    className="w-full inline-flex items-center justify-center px-3 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-[#283450] bg-white dark:bg-[#141C2E] hover:bg-slate-100 dark:hover:bg-[#1B253B] text-slate-700 dark:text-[#C6CEE0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t('profile.rewardInspectBtn', uiLang)}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Achievement Detail Dialog */}
      {selectedBadge && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedBadgeId(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 dark:bg-[#080B12]/80 backdrop-blur-xs"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="streak-reward-modal-title"
            data-testid="streak-reward-detail-dialog"
            className="relative w-full max-w-md bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-[#1D263B] rounded-xl p-6 sm:p-7 space-y-5 shadow-2xl text-slate-900 dark:text-[#F1F4FA]"
          >
            <button
              type="button"
              onClick={() => setSelectedBadgeId(null)}
              aria-label={t('profile.rewardModalClose', uiLang)}
              className="absolute top-4 right-4 p-2 rounded-lg text-slate-500 dark:text-[#8E99B2] hover:text-slate-900 dark:hover:text-[#F1F4FA] hover:bg-slate-100 dark:hover:bg-[#141C2E] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {(() => {
              const loc = localizeStreakReward(
                selectedBadge.daysRequired,
                {
                  tierLabel: selectedBadge.tierLabel,
                  title: selectedBadge.title,
                  badgeSubtitle: selectedBadge.badgeSubtitle,
                  description: selectedBadge.description,
                  perkLabel: selectedBadge.perkLabel
                },
                uiLang
              );

              return (
                <>
                  <div className="flex flex-col items-center text-center space-y-3 pt-2">
                    <StreakRewardBadgeEmblem
                      tier={selectedBadge.tier}
                      daysRequired={selectedBadge.daysRequired}
                      unlocked={selectedBadge.unlocked}
                      size="lg"
                    />
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-slate-500 dark:text-[#8E99B2]">
                        {loc.tierLabel}
                      </div>
                      <h3
                        id="streak-reward-modal-title"
                        className="text-xl font-bold text-slate-900 dark:text-[#F1F4FA] tracking-tight"
                      >
                        {loc.title}
                      </h3>
                      <p className="text-xs font-medium text-slate-600 dark:text-[#C6CEE0]">
                        {loc.badgeSubtitle}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-[#8E99B2] leading-relaxed text-center">
                    {loc.description}
                  </p>

                  <div className="border-t border-b border-slate-200 dark:border-[#1D263B] py-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-[#8E99B2]">
                        {t('profile.rewardModalRequirement', uiLang, {
                          days: selectedBadge.daysRequired
                        })}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-[#F1F4FA]">
                        {t('profile.rewardDaysProgress', uiLang, {
                          done: selectedBadge.currentProgressDays,
                          goal: selectedBadge.daysRequired
                        })}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-[#8E99B2]">
                        {t('profile.rewardModalRewardLabel', uiLang)}
                      </span>
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        {loc.perkLabel}
                      </span>
                    </div>
                    {selectedBadge.unlocked && selectedBadge.unlockedAt && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-[#8E99B2]">
                          {t('profile.rewardUnlocked', uiLang)}
                        </span>
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          {formatUnlockDate(selectedBadge.unlockedAt)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    {selectedBadge.unlocked && !selectedBadge.claimed && (
                      <button
                        type="button"
                        onClick={() => onClaimReward(selectedBadge.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#5C6AE0] hover:bg-[#6A77E8] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {t('profile.rewardClaimXp', uiLang, { xp: selectedBadge.bonusXp })}
                        </span>
                      </button>
                    )}

                    {selectedBadge.unlocked && selectedBadge.claimed && (
                      <button
                        type="button"
                        onClick={() => onToggleFeatured(selectedBadge.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#5C6AE0] hover:bg-[#6A77E8] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Pin className="w-3.5 h-3.5" />
                        <span>
                          {selectedBadge.isFeatured
                            ? t('profile.rewardFeaturedActive', uiLang)
                            : t('profile.rewardFeatureBtn', uiLang)}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSelectedBadgeId(null)}
                      className="px-4 py-2.5 rounded-lg bg-slate-100 dark:bg-[#141C2E] hover:bg-slate-200 dark:hover:bg-[#1B253B] text-slate-800 dark:text-[#C6CEE0] border border-slate-300 dark:border-[#283450] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {t('profile.rewardModalClose', uiLang)}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </section>
  );
};
