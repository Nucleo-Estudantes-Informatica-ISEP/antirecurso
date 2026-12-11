// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import config from '@/config';
import {
  hasAnalyticsConsent,
  readConsent,
  subscribeConsent,
  writeConsent
} from './consent';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('consent storage', () => {
  it('defaults to unset and disallows analytics', () => {
    expect(readConsent()).toBe('unset');
    expect(hasAnalyticsConsent(readConsent())).toBe(false);
  });

  it('treats legacy essential-only confirmation as essential without enabling analytics', () => {
    localStorage.setItem(config.localStorage.consent, 'yes');
    expect(readConsent()).toBe('essential');
    expect(hasAnalyticsConsent(readConsent())).toBe(false);
  });

  it('treats unknown stored values as unset', () => {
    localStorage.setItem(config.localStorage.consent, 'unexpected');
    expect(readConsent()).toBe('unset');
    expect(hasAnalyticsConsent(readConsent())).toBe(false);
  });

  it('persists explicit essential and analytics choices and notifies listeners', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeConsent(listener);

    writeConsent('analytics');
    expect(readConsent()).toBe('analytics');
    expect(hasAnalyticsConsent(readConsent())).toBe(true);
    expect(listener).toHaveBeenLastCalledWith('analytics');

    writeConsent('essential');
    expect(readConsent()).toBe('essential');
    expect(hasAnalyticsConsent(readConsent())).toBe(false);
    expect(listener).toHaveBeenLastCalledWith('essential');

    unsubscribe();
    writeConsent('analytics');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('reacts to cross-tab storage events for the consent key only', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeConsent(listener);

    localStorage.setItem(config.localStorage.consent, 'analytics');
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated-key' }));
    expect(listener).not.toHaveBeenCalled();

    window.dispatchEvent(new StorageEvent('storage', { key: config.localStorage.consent }));
    expect(listener).toHaveBeenCalledWith('analytics');

    unsubscribe();
  });

  it('fails closed when localStorage access throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(readConsent()).toBe('unset');
  });
});
