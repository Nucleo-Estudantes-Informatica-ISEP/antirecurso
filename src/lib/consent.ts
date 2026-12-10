import config from '@/config';

export type ConsentState = 'unset' | 'essential' | 'analytics';
export type ConsentChoice = 'essential' | 'analytics';

const CONSENT_CHANGE_EVENT = 'antirecurso:consent-change';
let revokedForPage = false;

function normalizeStoredConsent(raw: string | null): ConsentState {
  if (raw === 'analytics') return 'analytics';
  // Legacy 'yes' only acknowledged essential cookies and must never opt users into analytics.
  if (raw === 'essential' || raw === 'yes') return 'essential';
  return 'unset';
}

export function readConsent(): ConsentState {
  if (typeof window === 'undefined') return 'unset';
  if (revokedForPage) return 'essential';
  try {
    return normalizeStoredConsent(window.localStorage.getItem(config.localStorage.consent));
  } catch {
    return 'unset';
  }
}

export function writeConsent(choice: ConsentChoice): boolean {
  if (typeof window === 'undefined') return false;
  let saved = false;
  try {
    window.localStorage.setItem(config.localStorage.consent, choice);
    revokedForPage = false;
    saved = true;
  } catch {
    // Keep an unreadable or stale stored opt-in from overriding a revocation on this page.
    if (choice === 'essential') revokedForPage = true;
  }
  window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
  return saved;
}

export function hasAnalyticsConsent(state: ConsentState): boolean {
  return state === 'analytics';
}

export function subscribeConsent(listener: (state: ConsentState) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleCustom = () => listener(readConsent());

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
