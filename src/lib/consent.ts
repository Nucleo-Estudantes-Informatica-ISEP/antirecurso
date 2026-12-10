import config from '@/config';

export type ConsentState = 'unset' | 'essential' | 'analytics';
export type ConsentChoice = 'essential' | 'analytics';

const CONSENT_CHANGE_EVENT = 'antirecurso:consent-change';

function normalizeStoredConsent(raw: string | null): ConsentState {
  if (raw === 'analytics') return 'analytics';
  // Legacy 'yes' only acknowledged essential cookies and must never opt users into analytics.
  if (raw === 'essential' || raw === 'yes') return 'essential';
  return 'unset';
}

export function readConsent(): ConsentState {
  if (typeof window === 'undefined') return 'unset';
  try {
    return normalizeStoredConsent(window.localStorage.getItem(config.localStorage.consent));
  } catch {
    return 'unset';
  }
}

export function writeConsent(choice: ConsentChoice): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(config.localStorage.consent, choice);
  } catch {
    // Ignore storage write failures in restricted browser modes.
  }
  window.dispatchEvent(new CustomEvent<ConsentChoice>(CONSENT_CHANGE_EVENT, { detail: choice }));
}

export function hasAnalyticsConsent(state: ConsentState): boolean {
  return state === 'analytics';
}

export function subscribeConsent(listener: (state: ConsentState) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleCustom = (event: Event) => {
    const detail = (event as CustomEvent<ConsentChoice>).detail;
    listener(detail === 'analytics' || detail === 'essential' ? detail : readConsent());
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === config.localStorage.consent) {
      listener(readConsent());
    }
  };

  window.addEventListener(CONSENT_CHANGE_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener(CONSENT_CHANGE_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}
