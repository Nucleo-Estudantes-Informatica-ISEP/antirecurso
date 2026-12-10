import { withoutLang } from '@/i18n/translations';
import { hasAnalyticsConsent, readConsent } from './consent';

export type AnalyticsPrimitive = string | number | boolean;
export type AnalyticsEventData = Record<string, AnalyticsPrimitive>;

export interface UmamiTracker {
  track: {
    (updater: (props: Record<string, unknown>) => Record<string, unknown>): void;
    (eventName: string, data?: AnalyticsEventData): void;
  };
}

declare global {
  interface Window {
    umami?: UmamiTracker;
  }
}

export interface AnalyticsEventMap {
  exam_started: {
    subject_id: number;
    mode: string;
    resumed: boolean;
    authenticated: boolean;
  };
  exam_completed: {
    subject_id: number;
    mode: string;
    passed: boolean;
    authenticated: boolean;
  };
  note_opened: {
    subject_id: number;
  };
  note_liked: {
    subject_id: number;
    liked: boolean;
  };
  language_changed: {
    from: 'pt' | 'en';
    to: 'pt' | 'en';
  };
}

export type AnalyticsEventName = keyof AnalyticsEventMap;

const EXCLUDED_ROUTE_PREFIXES = [
  '/api',
  '/admin',
  '/login',
  '/register',
  '/reset-password',
  '/account',
  '/conta'
];

const ALLOWED_EXAM_MODES = new Set(['default', 'realistic', 'new', 'wrong', 'hard', 'custom']);
const ALLOWED_LANGS = new Set(['pt', 'en']);

let runtimeEnabled = false;

export function setAnalyticsRuntimeEnabled(enabled: boolean): void {
  runtimeEnabled = enabled;
}

export function isAnalyticsRuntimeEnabled(): boolean {
  return runtimeEnabled;
}

export function sanitizeAnalyticsPath(rawPath: string): string | null {
  const withoutQuery = rawPath.split(/[?#]/, 1)[0]?.trim() ?? '';
  if (!withoutQuery.startsWith('/')) return null;

  const normalized = withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, '') : '/';
  const bare = withoutLang(normalized);

  if (EXCLUDED_ROUTE_PREFIXES.some((prefix) => bare === prefix || bare.startsWith(`${prefix}/`))) {
    return null;
  }

  return normalized.replace(
    /^(\/(?:pt|en))?\/exams\/\d+\/(review|points)$/,
    (_match, langPrefix: string | undefined, segment: string) =>
      `${langPrefix ?? ''}/exams/[id]/${segment}`
  );
}

function sanitizeEventPayload<K extends AnalyticsEventName>(
  name: K,
  payload: AnalyticsEventMap[K]
): AnalyticsEventData | null {
  switch (name) {
    case 'exam_started': {
      const p = payload as AnalyticsEventMap['exam_started'];
      if (!Number.isInteger(p.subject_id) || p.subject_id <= 0) return null;
      return {
        subject_id: p.subject_id,
        mode: ALLOWED_EXAM_MODES.has(p.mode) ? p.mode : 'other',
        resumed: Boolean(p.resumed),
        authenticated: Boolean(p.authenticated)
      };
    }
    case 'exam_completed': {
      const p = payload as AnalyticsEventMap['exam_completed'];
      if (!Number.isInteger(p.subject_id) || p.subject_id <= 0) return null;
      return {
        subject_id: p.subject_id,
        mode: ALLOWED_EXAM_MODES.has(p.mode) ? p.mode : 'other',
        passed: Boolean(p.passed),
        authenticated: Boolean(p.authenticated)
      };
    }
    case 'note_opened': {
      const p = payload as AnalyticsEventMap['note_opened'];
      if (!Number.isInteger(p.subject_id) || p.subject_id <= 0) return null;
      return { subject_id: p.subject_id };
    }
    case 'note_liked': {
      const p = payload as AnalyticsEventMap['note_liked'];
      if (!Number.isInteger(p.subject_id) || p.subject_id <= 0) return null;
      return { subject_id: p.subject_id, liked: Boolean(p.liked) };
    }
    case 'language_changed': {
      const p = payload as AnalyticsEventMap['language_changed'];
      if (!ALLOWED_LANGS.has(p.from) || !ALLOWED_LANGS.has(p.to)) return null;
      return { from: p.from, to: p.to };
    }
    default:
      return null;
  }
}

function getActiveTracker(): UmamiTracker | null {
  if (!runtimeEnabled || typeof window === 'undefined') return null;
  if (!hasAnalyticsConsent(readConsent())) return null;
  if (typeof window.umami?.track !== 'function') return null;
  return window.umami;
}

export function trackPageView(pathname: string): boolean {
  const tracker = getActiveTracker();
  if (!tracker) return false;

  const sanitizedPath = sanitizeAnalyticsPath(pathname);
  if (!sanitizedPath) return false;

  try {
    tracker.track((props) => ({ ...props, url: sanitizedPath }));
    return true;
  } catch {
    return false;
  }
}

export function trackEvent<K extends AnalyticsEventName>(
  name: K,
  payload: AnalyticsEventMap[K]
): boolean {
  const tracker = getActiveTracker();
  if (!tracker) return false;

  const sanitized = sanitizeEventPayload(name, payload);
  if (!sanitized) return false;

  try {
    tracker.track(name, sanitized);
    return true;
  } catch {
    return false;
  }
}
