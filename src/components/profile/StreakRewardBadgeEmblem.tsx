import React from 'react';
import { StreakRewardTier } from '../../types';

interface StreakRewardBadgeEmblemProps {
  tier: StreakRewardTier;
  daysRequired: 7 | 30 | 100;
  unlocked: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: 28,
  md: 64,
  lg: 96
} as const;

export const StreakRewardBadgeEmblem: React.FC<StreakRewardBadgeEmblemProps> = ({
  tier,
  daysRequired,
  unlocked,
  size = 'md',
  className = ''
}) => {
  const px = SIZE_MAP[size];
  const uid = `${tier}-${daysRequired}-${size}-${unlocked ? 'on' : 'off'}`;

  if (!unlocked) {
    return (
      <svg
        width={px}
        height={px}
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <polygon
          points="40,6 70,22 70,58 40,74 10,58 10,22"
          className="fill-slate-100 dark:fill-[#111827] stroke-slate-300 dark:stroke-[#2A3650]"
          strokeWidth="2.5"
          strokeDasharray="4 3"
        />
        <polygon
          points="40,14 63,26 63,54 40,66 17,54 17,26"
          className="fill-slate-50/70 dark:fill-[#0B101B] stroke-slate-200 dark:stroke-[#1E2940]"
          strokeWidth="1.5"
        />
        <rect
          x="32"
          y="34"
          width="16"
          height="13"
          rx="3"
          className="fill-slate-300 dark:fill-[#26324A]"
        />
        <path
          d="M35 34V30.5C35 27.7 37.2 25.5 40 25.5C42.8 25.5 45 27.7 45 30.5V34"
          className="stroke-slate-400 dark:stroke-[#475575]"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <text
          x="40"
          y="60"
          textAnchor="middle"
          className="fill-slate-500 dark:fill-[#64748B]"
          fontSize="10"
          fontWeight="700"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {daysRequired}d
        </text>
      </svg>
    );
  }

  if (tier === 'bronze') {
    return (
      <svg
        width={px}
        height={px}
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <defs>
          <linearGradient id={`bronze-rim-${uid}`} x1="12" y1="8" x2="68" y2="72" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="50%" stopColor="#D97706" />
            <stop offset="100%" stopColor="#92400E" />
          </linearGradient>
          <linearGradient id={`bronze-core-${uid}`} x1="40" y1="12" x2="40" y2="68" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#451A03" />
            <stop offset="100%" stopColor="#1C0A00" />
          </linearGradient>
          <linearGradient id={`bronze-flame-${uid}`} x1="40" y1="20" x2="40" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE68A" />
            <stop offset="55%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <polygon
          points="40,5 70,22 70,58 40,75 10,58 10,22"
          fill={`url(#bronze-rim-${uid})`}
        />
        <polygon
          points="40,11 64.5,25 64.5,55 40,69 15.5,55 15.5,25"
          fill={`url(#bronze-core-${uid})`}
          stroke="#FBBF24"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <path
          d="M41.5 21C41.5 21 50 28.5 50 36.5C50 42.3 45.5 47 40 47C34.5 47 30 42.3 30 36.5C30 32.5 32.2 29 34.4 26.8C34.4 29.8 36.4 31.4 36.4 31.4C36.4 31.4 36.2 25.5 41.5 21Z"
          fill={`url(#bronze-flame-${uid})`}
        />
        <path
          d="M40 34C42.2 36.2 43.2 38.4 43.2 40.5C43.2 42.6 41.8 44.2 40 44.2C38.2 44.2 36.8 42.6 36.8 40.5C36.8 38.2 38.3 36 40 34Z"
          fill="#FEF3C7"
        />
        <text
          x="40"
          y="61"
          textAnchor="middle"
          fill="#FDE68A"
          fontSize="10.5"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          7D
        </text>
      </svg>
    );
  }

  if (tier === 'gold') {
    return (
      <svg
        width={px}
        height={px}
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <defs>
          <linearGradient id={`gold-rim-${uid}`} x1="10" y1="8" x2="70" y2="72" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="45%" stopColor="#EAB308" />
            <stop offset="100%" stopColor="#A16207" />
          </linearGradient>
          <linearGradient id={`gold-core-${uid}`} x1="40" y1="12" x2="40" y2="68" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1E293B" />
            <stop offset="100%" stopColor="#0F172A" />
          </linearGradient>
          <linearGradient id={`gold-star-${uid}`} x1="40" y1="21" x2="40" y2="49" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF9C3" />
            <stop offset="55%" stopColor="#FACC15" />
            <stop offset="100%" stopColor="#CA8A04" />
          </linearGradient>
        </defs>
        <circle cx="40" cy="40" r="34" fill={`url(#gold-rim-${uid})`} />
        <circle
          cx="40"
          cy="40"
          r="28.5"
          fill={`url(#gold-core-${uid})`}
          stroke="#FEF08A"
          strokeOpacity="0.65"
          strokeWidth="1.5"
        />
        <circle
          cx="40"
          cy="40"
          r="23.5"
          stroke="#EAB308"
          strokeOpacity="0.35"
          strokeWidth="1"
          strokeDasharray="2.5 2.5"
        />
        <path
          d="M40 20L44.2 29.8L54.8 30.8L46.8 37.9L49.2 48.2L40 42.8L30.8 48.2L33.2 37.9L25.2 30.8L35.8 29.8L40 20Z"
          fill={`url(#gold-star-${uid})`}
        />
        <text
          x="40"
          y="60"
          textAnchor="middle"
          fill="#FEF08A"
          fontSize="10.5"
          fontWeight="800"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          30D
        </text>
      </svg>
    );
  }

  // 100-day Diamond / Polyglot Crown Crest
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={`diamond-rim-${uid}`} x1="8" y1="6" x2="72" y2="74" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0E7FF" />
          <stop offset="45%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#4338CA" />
        </linearGradient>
        <linearGradient id={`diamond-core-${uid}`} x1="40" y1="10" x2="40" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E1B4B" />
          <stop offset="100%" stopColor="#090D1A" />
        </linearGradient>
        <linearGradient id={`diamond-crown-${uid}`} x1="40" y1="22" x2="40" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="60%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>
      <path
        d="M40 4L67 16L74 44L58 69L40 76L22 69L6 44L13 16L40 4Z"
        fill={`url(#diamond-rim-${uid})`}
      />
      <path
        d="M40 10L62.5 20L68.5 43.5L54.5 64L40 70L25.5 64L11.5 43.5L17.5 20L40 10Z"
        fill={`url(#diamond-core-${uid})`}
        stroke="#C7D2FE"
        strokeOpacity="0.6"
        strokeWidth="1.3"
      />
      <path
        d="M23 44L26 27L34.5 34.5L40 22L45.5 34.5L54 27L57 44H23Z"
        fill={`url(#diamond-crown-${uid})`}
      />
      <rect x="23" y="45.5" width="34" height="3.5" rx="1.5" fill="#FDE68A" />
      <circle cx="40" cy="21" r="2.2" fill="#E0E7FF" />
      <circle cx="26" cy="26" r="1.8" fill="#E0E7FF" />
      <circle cx="54" cy="26" r="1.8" fill="#E0E7FF" />
      <text
        x="40"
        y="61"
        textAnchor="middle"
        fill="#E0E7FF"
        fontSize="10"
        fontWeight="800"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        100D
      </text>
    </svg>
  );
};
