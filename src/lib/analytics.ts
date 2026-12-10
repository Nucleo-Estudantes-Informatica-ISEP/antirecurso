import { withoutLang } from '@/i18n/translations';
import { hasAnalyticsConsent, readConsent } from './consent';

export type AnalyticsPrimitive = string | number | boolean;
export type AnalyticsEventData = Record<string, AnalyticsPrimitive>;

interface UmamiPageContext {
  website: string;
  hostname: string;
}

interface AnalyticsPayload {
  url: string;
  name?: AnalyticsEventName;
  data?: AnalyticsEventData;
}

export interface UmamiTracker {
  track: (buildPayload: (props: UmamiPageContext) => UmamiPageContext & AnalyticsPayload) => void;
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

const ALLOWED_STATIC_PATHS = new Set([
  '/', '/about', '/changelog', '/cookie-policy', '/exams', '/notes', '/preferences',
  '/privacy-policy', '/profile', '/scoreboard'
]);

const ALLOWED_EXAM_MODES = new Set(['default', 'realistic', 'new', 'wrong', 'hard', 'custom']);
const ALLOWED_LANGS = new Set(['pt', 'en']);
const MAX_PENDING_EVENTS = 20;
const pendingEvents: AnalyticsPayload[] = [];

let runtimeEnabled = false;

export function setAnalyticsRuntimeEnabled(enabled: boolean): void {
  runtimeEnabled = enabled;
  if (!enabled) clearPendingAnalyticsEvents();
}

export function isAnalyticsRuntimeEnabled(): boolean {
  return runtimeEnabled;
}

export function sanitizeAnalyticsPath(rawPath: string): string | null {
  const withoutQuery = rawPath.split(/[?#]/, 1)[0]?.trim() ?? '';
  if (!withoutQuery.startsWith('/')) return null;

  const normalized = withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, '') : '/';
  const bare = withoutLang(normalized);

  if (ALLOWED_STATIC_PATHS.has(bare) || /^\/(?:notes|scoreboard|stats)\/\d+$/.test(bare)) {
    return normalized;
  }

  const examAnswer = bare.match(/^\/exams\/\d+\/answer(?:\/([^/]+))?$/);
  if (examAnswer && (!examAnswer[1] || ALLOWED_EXAM_MODES.has(examAnswer[1]))) {
    return normalized;
  }

  const privateExam = normalized.match(/^(\/(?:pt|en))?\/exams\/[^/]+\/(review|points)$/);
  return privateExam ? `${privateExam[1] ?? ''}/exams/[id]/${privateExam[2]}` : null;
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

function canTrack(): boolean {
  return runtimeEnabled && typeof window !== 'undefined' && hasAnalyticsConsent(readConsent());
}

function getReadyTracker(): UmamiTracker | null {
  return typeof window.umami?.track === 'function' ? window.umami : null;
}

function send(tracker: UmamiTracker, payload: AnalyticsPayload): boolean {
  try {
    tracker.track(({ website, hostname }) => ({ website, hostname, ...payload }));
    return true;
  } catch {
    return false;
  }
}

export function clearPendingAnalyticsEvents(): void {
  pendingEvents.length = 0;
}

export function flushPendingAnalyticsEvents(): void {
  if (!canTrack()) {
    clearPendingAnalyticsEvents();
    return;
  }

  const tracker = getReadyTracker();
  if (!tracker) return;

  for (const payload of pendingEvents.splice(0)) {
    send(tracker, payload);
  }
}

export function trackPageView(pathname: string): boolean {
  if (!canTrack()) return false;

  const tracker = getReadyTracker();
  const url = sanitizeAnalyticsPath(pathname);
  return Boolean(tracker && url && send(tracker, { url }));
}

export function trackEvent<K extends AnalyticsEventName>(
  name: K,
  payload: AnalyticsEventMap[K],
  pathname?: string
): boolean {
  if (!canTrack()) return false;

  const url = sanitizeAnalyticsPath(pathname ?? window.location.pathname);
  const sanitized = sanitizeEventPayload(name, payload);
  if (!url || !sanitized) return false;

  const event = { url, name, data: sanitized };
  const tracker = getReadyTracker();
  if (!tracker) {
    if (pendingEvents.length === MAX_PENDING_EVENTS) pendingEvents.shift();
    pendingEvents.push(event);
    return true;
  }

  flushPendingAnalyticsEvents();
  return send(tracker, event);
}
