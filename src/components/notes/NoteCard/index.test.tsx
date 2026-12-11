// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/i18n/client';
import { setAnalyticsRuntimeEnabled } from '@/lib/analytics';
import { writeConsent } from '@/lib/consent';
import { requestNoteVisit, toggleNoteLike } from '@/services/noteActions';
import type Note from '@/types/Note';
import NoteCard from './index';

vi.mock('@/hooks/useSession', () => ({
  default: () => ({ user: { id: 99 }, token: 'session', isLoading: false })
}));

vi.mock('@/services/noteActions', () => ({
  requestNoteVisit: vi.fn(),
  toggleNoteLike: vi.fn()
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, id, className }: React.HTMLAttributes<HTMLDivElement>) => (
      <div id={id} className={className}>
        {children}
      </div>
    )
  }
}));

const sampleNote: Note = {
  id: 8,
  title: 'Private title should not be tracked',
  url: null,
  views: 12,
  user: { id: 3, name: 'Author Name', avatar: 'hash' },
  subject: { id: 17, name: 'Web Engineering', slug: 'WEB', year: 2, scores: [] },
  description: 'Summary text',
  n_pages: 4,
  likes: 2,
  is_liked: false,
  created_at: new Date('2026-01-01T00:00:00Z'),
  upload_id: null
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  setAnalyticsRuntimeEnabled(false);
  delete window.umami;
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('NoteCard analytics', () => {
  it('ignores a second like click until the first request settles', async () => {
    history.replaceState(null, '', '/en/notes/17');
    let finishToggle = () => {};
    const pending = new Promise<void>((resolve) => {
      finishToggle = resolve;
    });
    const toggleNoteLikeMock = vi.mocked(toggleNoteLike);
    toggleNoteLikeMock.mockClear().mockReturnValueOnce(pending);
    toggleNoteLikeMock.mockResolvedValue(undefined);
    const track = vi.fn();
    window.umami = { track };
    setAnalyticsRuntimeEnabled(true);
    writeConsent('analytics');

    render(
      <LanguageProvider lang="en">
        <NoteCard note={sampleNote} />
      </LanguageProvider>
    );

    const button = screen.getByRole('button', { name: '2' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(toggleNoteLikeMock).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    expect(track).not.toHaveBeenCalled();

    history.replaceState(null, '', '/en/login');
    finishToggle();
    const likedButton = await screen.findByRole('button', { name: '3' });
    expect(likedButton).toBeEnabled();
    expect(track).toHaveBeenCalledTimes(1);
    expect(track.mock.calls[0][0]({})).toMatchObject({
      url: '/en/notes/17', name: 'note_liked', data: { subject_id: 17, liked: true }
    });

    history.replaceState(null, '', '/en/notes/17');
    fireEvent.click(likedButton);
    expect(await screen.findByRole('button', { name: '2' })).toBeEnabled();
    expect(track).toHaveBeenCalledTimes(2);
    expect(track.mock.calls[1][0]({}).data.liked).toBe(false);
  });

  it('tracks note_opened and note_liked with only subject_id and liked state', async () => {
    history.replaceState(null, '', '/en/notes/17');
    const track = vi.fn();
    window.umami = { track };
    setAnalyticsRuntimeEnabled(true);
    writeConsent('analytics');
    vi.mocked(requestNoteVisit).mockResolvedValue('https://files.example.test/signed?token=secret');
    vi.mocked(toggleNoteLike).mockResolvedValue(undefined);
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(
      <LanguageProvider lang="en">
        <NoteCard note={sampleNote} />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'View study notes' }));
    history.replaceState(null, '', '/en/about');
    await waitFor(() => expect(track).toHaveBeenCalledTimes(1));
    expect(track.mock.calls[0][0]({})).toMatchObject({
      url: '/en/notes/17', name: 'note_opened', data: { subject_id: 17 }
    });
    expect(openSpy).toHaveBeenCalledWith(
      'https://files.example.test/signed?token=secret',
      '_blank',
      'noopener,noreferrer'
    );

    history.replaceState(null, '', '/en/notes/17');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => expect(track).toHaveBeenCalledTimes(2));
    expect(track.mock.calls[1][0]({})).toMatchObject({
      name: 'note_liked', data: { subject_id: 17, liked: true }
    });
  });
});
