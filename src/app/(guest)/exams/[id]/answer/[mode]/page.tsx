'use client';

import { useLanguage, useMessages } from '@/i18n/client';

import { use, useContext, useEffect, useEffectEvent, useRef, useState } from 'react';

import { useTheme } from 'next-themes';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import Link, { useRouter } from '@/i18n/navigation';
import swal from 'sweetalert';

import { ExamContext } from '@/contexts/ExamContext';
import { trackEvent } from '@/lib/analytics';
import generateExam from '@/services/generateExam';
import { apiFetch, ApiResponseError, throwApiResponseError } from '@/services/apiClient';
import {
  getLocalExamStateKey,
  parseSavedExamState,
  type SavedExamState
} from '@/services/examState';
import getSubjectNameById from '@/utils/getSubjectNameById';

import ExamNumeration from '@/components/exams/ExamNumeration';
import ExamNumerationContainer from '@/components/exams/ExamNumerationContainer';
import QuestionPrompt from '@/components/exams/QuestionPrompt';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import useAnswerableExamNavigation from '@/hooks/useAnswerableExamNavigation';
import useSession from '@/hooks/useSession';
import ProtectedResourceError from '@/components/ProtectedResourceError';
import { ChevronLeft, ChevronRight, Clock, Loader2 } from 'lucide-react';
import { getShuffleSeed, reorderByIds, setShuffleSeed, shuffleWithSeed } from '@/utils/examShuffle';

interface ExamPageProps {
  params: Promise<{
    id: string;
    mode: string;
  }>;
}

const N_SKELETON_QUESTIONS = 10;

const Exam: React.FC<ExamPageProps> = ({ params }) => {
  const t = useMessages();
  const lang = useLanguage();
  const currentLanguage = useEffectEvent(() => lang);
  const loadMessage = useEffectEvent((key: Parameters<typeof t>[0]) => t(key));

  const resolvedParams = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();

  const nOfQuestions = searchParams.get('n_of_questions');
  const penalizingFactor = searchParams.get('penalizing_factor');
  const filter = searchParams.get('filter');
  const resume = searchParams.get('resume');

  const [subject, setSubject] = useState('');
  const [loadError, setLoadError] = useState<number | null>(null);
  const [submissionError, setSubmissionError] = useState<number | null>(null);
  const [retry, setRetry] = useState(0);

  const session = useSession();
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const examKeyRef = useRef<string | null>(null);
  const resumePromptShownRef = useRef(false);
  const pendingResumeRef = useRef<SavedExamState | null>(null);
  const restoredIndexRef = useRef<number | null>(null);

  const { setExamResult, examTime, setExamTime } = useContext(ExamContext);
  const {
    answers,
    setAnswers,
    submit,
    setQuestions,
    questions,
    wasAnswered,
    currentQuestionIndex,
    changeQuestion,
    removeEventListener,
    currentQuestion,
    selectAnswer,
    isSubmitting
  } = useAnswerableExamNavigation({
    subjectId: Number.parseInt(resolvedParams.id, 10),
    mode: resolvedParams.mode,
    nOfQuestions,
    penalizingFactor,
    filter,
    handleConfirm
  });

  useEffect(() => {
    if (questions.length && restoredIndexRef.current !== null) {
      changeQuestion(restoredIndexRef.current);
      restoredIndexRef.current = null;
    }
  }, [questions, changeQuestion]);

  async function handleConfirm() {
    if (isSubmitting || submissionError !== null) return;

    const pathname = window.location.pathname;
    removeEventListener();

    const data = {
      subject_id: Number.parseInt(resolvedParams.id, 10),
      answers: questions.map((q) => ({
        question_id: q.id,
        selected_option: answers.get(q.id) || null
      })),
      time: examTime
    };

    const urlParams = new URLSearchParams();
    urlParams.set('mode', resolvedParams.mode);
    if (resolvedParams.mode === 'custom' && nOfQuestions && penalizingFactor) {
      urlParams.set('n_of_questions', nOfQuestions);
      urlParams.set('penalizing_factor', penalizingFactor);
    }

    const path = `exams/verify?${urlParams.toString()}`;

    const headers: HeadersInit = {
      'Content-Type': 'application/json'
    };

    setSubmissionError(null);
    const request = { method: 'POST', headers, body: JSON.stringify(data) };
    let res: Response;
    try {
      res = await apiFetch(path, { ...request, authenticated: Boolean(session.token) });
    } catch {
      setSubmissionError(0);
      return;
    }

    if (res.status === 200) {
      const result = await res.json();
      setExamResult(result);
      trackEvent('exam_completed', {
        subject_id: Number.parseInt(resolvedParams.id, 10),
        mode: resolvedParams.mode,
        passed: Boolean(result?.passed),
        authenticated: Boolean(session.token)
      }, pathname);

      // Clear saved state
      try {
        const subjectId = Number.parseInt(resolvedParams.id, 10);
        localStorage.removeItem(getLocalExamStateKey(subjectId, resolvedParams.mode));
        if (session.token) {
          const mode = resolvedParams.mode;
          await apiFetch(`exams/state?subject_id=${subjectId}&mode=${encodeURIComponent(mode)}`, {
            authenticated: true,
            method: 'DELETE'
          });
        }
      } catch (err) {
        console.error('Error clearing saved state:', err);
      }

      router.push(`/exams/${resolvedParams.id}/points`);
    } else if (res.status === 401 || res.status >= 500) {
      setSubmissionError(res.status);
    } else {
      const detail = await throwApiResponseError(res, t('copy.could_not_submit_the_exam')).catch(
        (error: unknown) => (error instanceof Error ? error.message : String(error))
      );
      await swal(t('copy.an_error_occurred_while_submitting_the_exam'), detail, 'error', {
        className: themeRef.current === 'dark' ? 'swal-dark' : ''
      });
    }
  }

  useEffect(() => {
    if (session.isLoading) return;

    const pathname = window.location.pathname;
    let active = true;

    const examKey = `${resolvedParams.id}-${resolvedParams.mode}`;
    if (examKeyRef.current !== examKey) {
      examKeyRef.current = examKey;
      resumePromptShownRef.current = false;
      pendingResumeRef.current = null;
      restoredIndexRef.current = null;
    }

    async function initExam() {
      setLoadError(null);
      const subjectId = Number.parseInt(resolvedParams.id, 10);
      let savedState: SavedExamState | null = null;
      let resumeState: SavedExamState | null = pendingResumeRef.current;

      try {
        if (session.token) {
          const mode = resolvedParams.mode;
          const res = await apiFetch(
            `exams/state?subject_id=${subjectId}&mode=${encodeURIComponent(mode)}`,
            { authenticated: true }
          );
          if (res.status === 200) {
            const data = await res.json();
            savedState = parseSavedExamState(data.state, subjectId, resolvedParams.mode);
          }
        } else {
          const localStateKey = getLocalExamStateKey(subjectId, resolvedParams.mode);
          const localStr = localStorage.getItem(localStateKey);
          if (localStr) {
            const data = parseSavedExamState(JSON.parse(localStr), subjectId, resolvedParams.mode);
            // Check expiry (3 days = 3 * 24 * 60 * 60 * 1000)
            if (data && Date.now() - data.savedAt < 3 * 24 * 60 * 60 * 1000) {
              savedState = data;
            } else {
              localStorage.removeItem(localStateKey);
            }
          }
        }
      } catch (err) {
        console.error('Error checking saved exam state:', err);
      }

      if (!active) return;

      if (savedState && !resumePromptShownRef.current) {
        const resumeParam = resume;
        const modeMatches = savedState.mode === resolvedParams.mode;

        if (!resumeParam && modeMatches) {
          resumePromptShownRef.current = true;
          const shouldResume = await swal({
            title: loadMessage('copy.unfinished_exam'),
            text: loadMessage(
              'copy.you_have_an_unfinished_exam_for_this_subject_would_you_like_to_resume_it'
            ),
            icon: 'info',
            buttons: [loadMessage('copy.no_start_again'), loadMessage('copy.yes_continue')],
            className: themeRef.current === 'dark' ? 'swal-dark' : ''
          });

          if (!active) return;

          if (shouldResume) {
            resumeState = savedState;
            pendingResumeRef.current = savedState;
          }
        } else if (resumeParam === 'true' && modeMatches) {
          resumePromptShownRef.current = true;
          resumeState = savedState;
          pendingResumeRef.current = savedState;
        }

        if (modeMatches && !resumeState) {
          localStorage.removeItem(getLocalExamStateKey(subjectId, resolvedParams.mode));
          if (session.token) {
            const mode = resolvedParams.mode;
            await apiFetch(`exams/state?subject_id=${subjectId}&mode=${encodeURIComponent(mode)}`, {
              authenticated: true,
              method: 'DELETE'
            });
          }
        }
      }

      // Load fresh exam
      try {
        const exam = await generateExam(
          subjectId,
          resolvedParams.mode,
          session.token,
          resumeState?.n_of_questions ??
            (nOfQuestions ? Number.parseInt(nOfQuestions, 10) : undefined),
          resumeState?.filter ?? filter ?? undefined,
          currentLanguage()
        );

        if (!active) return;

        if (resumeState) {
          const restoredQuestions = reorderByIds(exam, resumeState.questionIds);
          if (restoredQuestions.length === resumeState.questionIds.length) {
            restoredIndexRef.current = resumeState.currentQuestionIndex;
            setQuestions(restoredQuestions);
            setAnswers(new Map<number, string>(resumeState.answers));
            setExamTime(resumeState.time);
            pendingResumeRef.current = null;
            trackEvent('exam_started', {
              subject_id: subjectId,
              mode: resolvedParams.mode,
              resumed: true,
              authenticated: Boolean(session.token)
            }, pathname);
            return;
          }

          localStorage.removeItem(getLocalExamStateKey(subjectId, resolvedParams.mode));
        }

        const storedSeed = getShuffleSeed(subjectId);
        let orderedQuestions = exam;

        if (storedSeed) {
          orderedQuestions = shuffleWithSeed(exam, storedSeed);
        } else {
          const newSeed = `${resolvedParams.mode}-${Date.now()}`;
          setShuffleSeed(subjectId, newSeed);
          orderedQuestions = shuffleWithSeed(exam, newSeed);
        }

        setQuestions(orderedQuestions);
        setExamTime(0);
        trackEvent('exam_started', {
          subject_id: subjectId,
          mode: resolvedParams.mode,
          resumed: false,
          authenticated: Boolean(session.token)
        }, pathname);
      } catch (error) {
        if (!active) return;
        if (
          !(error instanceof ApiResponseError) ||
          [0, 401].includes(error.status) ||
          error.status >= 500
        ) {
          setLoadError(error instanceof ApiResponseError ? error.status : 0);
          return;
        }
        await swal(
          loadMessage('copy.an_error_occurred_while_loading_the_exam'),
          error.message,
          'error',
          { className: themeRef.current === 'dark' ? 'swal-dark' : '' }
        );
        if (active) router.push('/exams');
      }
    }

    async function setSubjectName() {
      const name = await getSubjectNameById(Number.parseInt(resolvedParams.id, 10));
      if (active) setSubject(name);
    }

    initExam();
    setSubjectName();

    return () => {
      active = false;
    };
  }, [
    resolvedParams.id,
    resolvedParams.mode,
    router,
    setQuestions,
    setAnswers,
    setExamTime,
    changeQuestion,
    session.token,
    session.isLoading,
    nOfQuestions,
    filter,
    resume,
    retry
  ]);

  useEffect(() => {
    const interval = setInterval(() => {
      setExamTime((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [setExamTime]);

  const minutes = Math.floor(examTime / 60);
  const seconds = examTime % 60;

  const totalAnswered = answers.size;
  const totalQuestions = questions.length || 1;
  const progress = (totalAnswered / totalQuestions) * 100;

  return (
    <section className="w-full">
      {loadError !== null && (
        <div className="container">
          <ProtectedResourceError
            status={loadError}
            signInRequired={!session.token}
            onRetry={() => setRetry((value) => value + 1)}
          />
        </div>
      )}
      {submissionError !== null && (
        <div className="container">
          {submissionError === 401 ? (
            <ProtectedResourceError status={submissionError} />
          ) : (
            <div role="alert" className="my-4 space-y-3 rounded-lg border p-4">
              <p>{t('error.examSubmissionUnconfirmed')}</p>
              {session.token && (
                <Button asChild>
                  <Link href="/profile">{t('copy.history_of_your_completed_exams')}</Link>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {/* Sticky header */}
      <div className="sticky top-16 md:top-[4.5rem] z-20 bg-background/80 backdrop-blur-xl border-b">
        <div className="container py-3 md:py-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <Badge variant="soft" className="capitalize">
                {resolvedParams.mode}
              </Badge>
              <h1 className="text-sm md:text-lg font-semibold truncate">
                {t('copy.exam_for')}{' '}
                <span className="text-primary">
                  {subject || <Skeleton className="inline-block h-5 w-32 align-middle" />}
                </span>
              </h1>
            </div>
            <div className="flex items-center gap-2 text-sm font-bold tabular-nums">
              <Clock className="size-4 text-muted-foreground" />
              <span>
                {minutes.toString().padStart(2, '0')}:{seconds.toString().padStart(2, '0')}
              </span>
            </div>
          </div>

          {questions[0] && (
            <div className="flex items-center justify-between text-xs text-muted-foreground gap-3">
              <span>
                {totalAnswered} / {questions.length} {t('copy.answered')}
              </span>
              <div className="flex-1 h-1.5 max-w-md rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-primary to-brand-400 transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="whitespace-nowrap">
                {t('copy.question')} {currentQuestionIndex + 1}/{questions.length}
              </span>
            </div>
          )}
        </div>

        {/* Question Numeration */}
        {questions[0] ? (
          <div className="border-t">
            <div className="container flex items-center gap-2 py-2">
              <Button
                size="icon"
                variant="ghost"
                className="size-9 rounded-full shrink-0"
                onClick={() => changeQuestion(currentQuestionIndex - 1)}
                disabled={currentQuestionIndex === 0}
                aria-label={t('copy.previous_question')}
              >
                <ChevronLeft className="size-4" />
              </Button>
              <ExamNumerationContainer>
                {questions.map((question, i) => (
                  <ExamNumeration
                    key={question.id}
                    onClick={() => changeQuestion(i)}
                    wasAnswered={wasAnswered(i)}
                    active={currentQuestionIndex === i}
                    align={i < 2 ? 'end' : i > questions.length - 2 ? 'start' : 'center'}
                  >
                    {i + 1}
                  </ExamNumeration>
                ))}
              </ExamNumerationContainer>
              <Button
                size="icon"
                variant="ghost"
                className="size-9 rounded-full shrink-0"
                onClick={() => changeQuestion(currentQuestionIndex + 1)}
                disabled={currentQuestionIndex === questions.length - 1}
                aria-label={t('copy.next_question')}
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        ) : (
          <div className="border-t">
            <div className="container flex gap-2 py-2 overflow-hidden">
              {Array.from({ length: N_SKELETON_QUESTIONS }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-10 rounded-full shrink-0" />
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="container max-w-4xl py-6 md:py-10">
        {currentQuestion ? (
          <article className="space-y-6">
            <div
              className={`relative w-full overflow-hidden rounded-2xl border bg-muted ${
                currentQuestion.image === '' ? 'h-24 md:h-32' : 'h-64 md:h-[24rem]'
              }`}
            >
              {currentQuestion.image === '' ? (
                <Image
                  fill
                  alt={t('copy.illustration')}
                  className="object-cover"
                  src="/images/sample.webp"
                />
              ) : (
                <Image
                  fill
                  alt={t('copy.question_image')}
                  className="object-contain"
                  src={currentQuestion.image}
                />
              )}
            </div>

            <QuestionPrompt
              currentQuestion={currentQuestion}
              questionId={currentQuestion.id}
              selectAnswer={selectAnswer}
              currentQuestionIndex={currentQuestionIndex}
              answers={answers}
            />

            {/* Bottom controls */}
            <div className="mt-10 pt-6 border-t flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <Button
                variant="outline"
                onClick={() => changeQuestion(currentQuestionIndex - 1)}
                disabled={currentQuestionIndex === 0}
                className="w-full sm:w-auto"
              >
                <ChevronLeft className="size-4" />
                {t('copy.previous')}
              </Button>

              {currentQuestionIndex === questions.length - 1 ? (
                <form onSubmit={(e) => submit(e)} className="w-full sm:w-auto">
                  <Button type="submit" disabled={isSubmitting || submissionError !== null} className="w-full sm:w-auto">
                    {isSubmitting ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        {t('copy.submitting')}
                      </>
                    ) : (
                      t('copy.finish_exam')
                    )}
                  </Button>
                </form>
              ) : (
                <Button
                  onClick={() => changeQuestion(currentQuestionIndex + 1)}
                  className="w-full sm:w-auto"
                >
                  {t('copy.next')}
                  <ChevronRight className="size-4" />
                </Button>
              )}
            </div>
          </article>
        ) : (
          <div className="space-y-4">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
      </div>
    </section>
  );
};

export default Exam;
