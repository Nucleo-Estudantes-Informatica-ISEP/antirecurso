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

describe('ScoreIndicator', () => {
  it('animates the score count and renders matching 20-point scale values', () => {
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

    for (let step = 0; step < 75; step += 1) {
      act(() => {
        vi.advanceTimersByTime(10);
      });
    }

    expect(result).toHaveTextContent('75 em 100');
    expect(valores).toHaveTextContent('15 valores');
  });

  it('does not leak an undefined class name and merges custom classes', () => {
    const { container, rerender } = render(
      <LanguageProvider lang="en">
        <ScoreIndicator score={50} />
      </LanguageProvider>
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.className).not.toContain('undefined');
    expect(root.className).toContain('score-indicator');

    rerender(
      <LanguageProvider lang="en">
        <ScoreIndicator score={50} className="mt-4" />
      </LanguageProvider>
    );

    expect(root.className).toContain('score-indicator');
    expect(root.className).toContain('mt-4');
  });

  it('renders concentric semicircular track and progress arcs scaled to the score', () => {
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

    rerender(
      <LanguageProvider lang="en">
        <ScoreIndicator score={0} />
      </LanguageProvider>
    );
    expect(screen.getByTestId('score-indicator-progress').style.strokeDashoffset).toBe('100');
    expect(screen.getByTestId('score-indicator-progress').style.opacity).toBe('0');

    rerender(
      <LanguageProvider lang="en">
        <ScoreIndicator score={120} maxScore={100} />
      </LanguageProvider>
    );
    expect(screen.getByTestId('score-indicator-progress').style.strokeDashoffset).toBe('0');
    expect(screen.getByTestId('score-indicator-progress').style.opacity).toBe('1');

    rerender(
      <LanguageProvider lang="en">
        <ScoreIndicator score={50} maxScore={0} />
      </LanguageProvider>
    );
    expect(screen.getByTestId('score-indicator-progress').style.strokeDashoffset).toBe('100');
    expect(screen.getByTestId('score-indicator-progress').style.opacity).toBe('0');
  });
});
