// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/i18n/client';
import ScoreIndicator from './index';

vi.mock('@/styles/scoreIndicator.css', () => ({}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function stepTicks(count: number) {
  for (let step = 0; step < count; step += 1) {
    act(() => {
      vi.advanceTimersByTime(10);
    });
  }
}

describe('ScoreIndicator', () => {
  it('animates the score count, stops at target, and renders matching 20-point scale values', () => {
    vi.useFakeTimers();

    const { container } = render(
      <LanguageProvider lang="pt">
        <ScoreIndicator score={75} />
      </LanguageProvider>
    );

    const result = container.querySelector('.result');
    const valores = container.querySelector('.valores');
    expect(result).toHaveTextContent('0 em 100');
    expect(valores).toHaveTextContent('0 valores');

    stepTicks(75);
    expect(result).toHaveTextContent('75 em 100');
    expect(valores).toHaveTextContent('15 valores');

    // Additional ticks after reaching score do not advance the counter further.
    stepTicks(10);
    expect(result).toHaveTextContent('75 em 100');
    expect(valores).toHaveTextContent('15 valores');
  });

  it('preserves fractional score counting and custom positive maxScore scaling', () => {
    vi.useFakeTimers();

    const { container, unmount } = render(
      <LanguageProvider lang="en">
        <ScoreIndicator score={75.1} />
      </LanguageProvider>
    );

    stepTicks(80);
    expect(container.querySelector('.result')).toHaveTextContent('76 out of 100');
    expect(container.querySelector('.valores')).toHaveTextContent('15.2 points');
    expect(Number(screen.getByTestId('score-indicator-progress').style.strokeDashoffset)).toBeCloseTo(
      24.9,
      5
    );

    unmount();

    const custom = render(
      <LanguageProvider lang="en">
        <ScoreIndicator score={15} maxScore={20} />
      </LanguageProvider>
    );

    stepTicks(20);
    expect(custom.container.querySelector('.result')).toHaveTextContent('15 out of 20');
    expect(custom.container.querySelector('.valores')).toHaveTextContent('3 points');
    expect(screen.getByTestId('score-indicator-progress').style.strokeDashoffset).toBe('25');
  });

  it('does not leak an undefined class name and lets custom utility classes override defaults', () => {
    const { container, rerender } = render(
      <LanguageProvider lang="en">
        <ScoreIndicator score={50} />
      </LanguageProvider>
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.className).not.toContain('undefined');
    expect(root.className).toContain('score-indicator');
    expect(root.className).toContain('w-[320px]');

    rerender(
      <LanguageProvider lang="en">
        <ScoreIndicator score={50} className="w-48 mt-4" />
      </LanguageProvider>
    );

    expect(root.className).toContain('score-indicator');
    expect(root.className).toContain('w-48');
    expect(root.className).not.toContain('w-[320px]');
    expect(root.className).toContain('mt-4');
  });

  it('renders concentric semicircular track and progress arcs and clamps invalid or out-of-range scores', () => {
    const { rerender } = render(
      <LanguageProvider lang="en">
        <ScoreIndicator score={75} />
      </LanguageProvider>
    );

    const track = screen.getByTestId('score-indicator-track');
    const progress = screen.getByTestId('score-indicator-progress');

    expect(track.getAttribute('d')).toBeTruthy();
    expect(progress.getAttribute('d')).toBe(track.getAttribute('d'));
    expect(progress.getAttribute('pathLength')).toBe('100');
    expect(progress.style.strokeDashoffset).toBe('25');
    expect(progress.style.opacity).toBe('1');

    for (const [score, maxScore, expectedOffset, expectedOpacity] of [
      [0, 100, '100', '0'],
      [-10, 100, '100', '0'],
      [Number.NaN, 100, '100', '0'],
      [120, 100, '0', '1'],
      [50, 0, '100', '0']
    ] as const) {
      rerender(
        <LanguageProvider lang="en">
          <ScoreIndicator score={score} maxScore={maxScore} />
        </LanguageProvider>
      );
      expect(screen.getByTestId('score-indicator-progress').style.strokeDashoffset).toBe(
        expectedOffset
      );
      expect(screen.getByTestId('score-indicator-progress').style.opacity).toBe(expectedOpacity);
    }
  });
});
