'use client';

import { useEffect, useState } from 'react';
import { useMessages } from '@/i18n/client';
import { cn } from '@/lib/utils';
import toFixed from '@/utils/toFixed';

import '@/styles/scoreIndicator.css';

// Semicircle centered at (160, 160) with r=141 and strokeWidth=36 (1px outer anti-alias margin).
const GAUGE_VIEWBOX = '0 0 320 160';
const GAUGE_ARC_PATH = 'M 19 160 A 141 141 0 0 1 301 160';
const GAUGE_STROKE_WIDTH = 36;

interface ScoreIndicatorProps {
  score: number;
  maxScore?: number;
  className?: string;
}

const ScoreIndicator: React.FC<ScoreIndicatorProps> = ({ score, maxScore = 100, className }) => {
  const t = useMessages();

  const val = maxScore > 0 ? (score / maxScore) * 100 : 0;
  const clampedPercent = Number.isFinite(val) ? Math.min(100, Math.max(0, val)) : 0;
  const dashOffset = 100 - clampedPercent;

  const [scoreValue, setScoreValue] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      if (scoreValue < score) {
        setScoreValue(scoreValue + 1);
      }
    }, 10);

    return () => clearInterval(interval);
  }, [scoreValue, score]);

  return (
    <div className={cn('score-indicator w-[320px] max-w-full mx-auto', className)}>
      <div className="indicator">
        <svg
          className="indicator-gauge"
          viewBox={GAUGE_VIEWBOX}
          aria-hidden="true"
          focusable="false"
        >
          <path
            className="indicator-track"
            d={GAUGE_ARC_PATH}
            fill="none"
            strokeWidth={GAUGE_STROKE_WIDTH}
            strokeLinecap="butt"
            data-testid="score-indicator-track"
          />
          <path
            className="indicator-progress"
            d={GAUGE_ARC_PATH}
            fill="none"
            strokeWidth={GAUGE_STROKE_WIDTH}
            strokeLinecap="butt"
            pathLength={100}
            strokeDasharray="100 100"
            style={{
              strokeDashoffset: dashOffset,
              opacity: clampedPercent > 0 ? 1 : 0
            }}
            data-testid="score-indicator-progress"
          />
        </svg>
        <div className="indicator-labels">
          <span className="result">
            <span>{scoreValue}</span> {t('score.outOf')} <span>{maxScore}</span>
          </span>
          <span className="valores">
            <span>{toFixed(scoreValue / 5, 1)}</span> {t('copy.points')}
          </span>
        </div>
      </div>
    </div>
  );
};

export default ScoreIndicator;
