// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import config from '@/config';
import { writeConsent } from './consent';
import {
  sanitizeAnalyticsPath,
  setAnalyticsRuntimeEnabled,
  trackEvent,
  trackPageView
} from './analytics';

afterEach(() => {
  localStorage.clear();
  setAnalyticsRuntimeEnabled(false);
  delete window.umami;
  vi.restoreAllMocks();
});

describe('sanitizeAnalyticsPath', () => {
  it('strips query parameters and hashes from public paths', () => {
    expect(sanitizeAnalyticsPath('/en/exams?code=oauth-secret#section')).toBe('/en/exams');
    expect(sanitizeAnalyticsPath('/pt/exams/17/answer/custom?n_of_questions=10')).toBe(
      '/pt/exams/17/answer/custom'
    );
  });

  it('excludes admin, auth, account recovery, and API routes', () => {
    for (const excluded of [
      '/admin',
      '/en/admin',
      '/pt/admin/users',
      '/api/protected/user',
      '/en/login',
      '/pt/register',
      '/en/reset-password/verify',
      '/pt/account/resolve',
      '/pt/conta/resolver'
    ]) {
      expect(sanitizeAnalyticsPath(excluded)).toBeNull();
    }
  });

  it('masks private exam attempt identifiers on points and review routes', () => {
    expect(sanitizeAnalyticsPath('/en/exams/42/review')).toBe('/en/exams/[id]/review');
    expect(sanitizeAnalyticsPath('/pt/exams/99/points')).toBe('/pt/exams/[id]/points');
  });

  it('preserves public subject routes', () => {
    expect(sanitizeAnalyticsPath('/en/exams/17/answer')).toBe('/en/exams/17/answer');
    expect(sanitizeAnalyticsPath('/en/notes/17')).toBe('/en/notes/17');
    expect(sanitizeAnalyticsPath('/pt/stats/17')).toBe('/pt/stats/17');
    expect(sanitizeAnalyticsPath('/en/scoreboard/17')).toBe('/en/scoreboard/17');
  });
});

describe('trackPageView and trackEvent', () => {
  it('never tracks without both runtime enablement and explicit analytics consent', () => {
    const track = vi.fn();
    window.umami = { track };

    trackPageView('/en/exams');
    trackEvent('language_changed', { from: 'pt', to: 'en' });
    expect(track).not.toHaveBeenCalled();

    setAnalyticsRuntimeEnabled(true);
    localStorage.setItem(config.localStorage.consent, 'yes');
    trackPageView('/en/exams');
    trackEvent('language_changed', { from: 'pt', to: 'en' });
    expect(track).not.toHaveBeenCalled();

    writeConsent('essential');
    trackPageView('/en/exams');
    expect(track).not.toHaveBeenCalled();
  });

  it('tracks sanitized pageviews when runtime is enabled and consent is granted', () => {
    const track = vi.fn();
    window.umami = { track };
    setAnalyticsRuntimeEnabled(true);
    writeConsent('analytics');

    expect(trackPageView('/en/exams/42/review?token=secret')).toBe(true);
    expect(track).toHaveBeenCalledTimes(1);
    const updater = track.mock.calls[0][0] as (props: Record<string, unknown>) => Record<string, unknown>;
    expect(updater({ website: 'id', hostname: 'antirecurso.nei-isep.org', url: '/raw' })).toEqual({
      website: 'id',
      hostname: 'antirecurso.nei-isep.org',
      url: '/en/exams/[id]/review'
    });

    expect(trackPageView('/en/admin/users')).toBe(false);
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('tracks allowlisted events and strips unexpected or sensitive fields', () => {
    const track = vi.fn();
    window.umami = { track };
    setAnalyticsRuntimeEnabled(true);
    writeConsent('analytics');

    trackEvent('exam_completed', {
      subject_id: 17,
      mode: 'default',
      passed: true,
      authenticated: false,
      accessToken: 'secret-token',
      email: 'student@example.test',
      answers: [{ question_id: 1, selected_option: 'A' }]
    } as never);

    expect(track).toHaveBeenCalledWith('exam_completed', {
      subject_id: 17,
      mode: 'default',
      passed: true,
      authenticated: false
    });
  });

  it('silently ignores tracker errors so product flows never break', () => {
    window.umami = {
      track: () => {
        throw new Error('blocked');
      }
    };
    setAnalyticsRuntimeEnabled(true);
    writeConsent('analytics');

    expect(() => trackPageView('/en/exams')).not.toThrow();
    expect(() => trackEvent('note_opened', { subject_id: 17 })).not.toThrow();
  });
});
