// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthNeiSessionUnavailableError, getApiAccessToken } from '@/lib/server-auth';
import SubjectNotes from './page';

vi.mock('@/lib/server-auth', () => {
  class AuthNeiSessionUnavailableError extends Error {}
  return { getApiAccessToken: vi.fn(), AuthNeiSessionUnavailableError };
});
vi.mock('@/i18n/server', () => ({ getMessages: async () => vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/pt/notes/17',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn() })
}));

beforeEach(() => {
  vi.mocked(getApiAccessToken).mockResolvedValue('fixture-token');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it.each([401, 503])('shows recovery when loading subject notes returns %s', async (status) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));
  render(await SubjectNotes({ params: Promise.resolve({ id: '17' }) }));

  if (status === 401) {
    expect(screen.getByRole('link', { name: 'Iniciar sessão' })).toBeInTheDocument();
  } else {
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
  }
});

it('shows retry recovery when AuthNEI session verification is temporarily unavailable', async () => {
  vi.mocked(getApiAccessToken).mockRejectedValueOnce(new AuthNeiSessionUnavailableError());
  render(await SubjectNotes({ params: Promise.resolve({ id: '17' }) }));

  expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeInTheDocument();
});
