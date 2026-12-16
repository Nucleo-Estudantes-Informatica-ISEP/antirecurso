# Conditional (dependent) questions: domain model and design

Status: proposed design, no implementation. Covers the web app (`antirecurso`) and the API (`antirecurso-api-adonis`).

Verified against web `dev` at `699af5e` and API `origin/dev` at `b875c47`.

## Summary of decisions

| Design question | Decision |
| --- | --- |
| How A references B | A dependent question has exactly one parent question, stored in a new `question_dependencies` table keyed by the dependent question. A parent may have 1 to 4 dependents. |
| What unlocks A | v1 has a single condition, `answered`: the dependent is unlocked while its parent has a selected option. Option-based and correctness-based conditions are rejected for v1 (see [Rejected alternatives](#rejected-alternatives)). |
| Nesting | One level only: a parent is always independent and a dependent is never a parent. The schema is a self-reference, so a later depth increase is a constant change, not a migration. |
| Exam modes | `default`, `new`, `wrong`, `hard` and `custom` may serve dependents. `realistic` never does. Dependents are served only to authenticated clients that opt in and generate with a stored attempt. |
| Persistence and API | New table, additive `depends_on` field on generated questions, dependency copied into the immutable attempt snapshot, additive `conditional` generation query parameter. No change to `questions`, `options` or the saved-state version. |
| Save and resume | Locked state is derived, never stored. Saved answers never contain locked questions. Resume reads the stored attempt instead of regenerating. |
| Order and rendering | The server returns presentation order: units shuffled, each parent immediately followed by its dependents. Locked dependents keep their numbered slot but show no content and are not navigable. |
| Invalid graphs | One `QuestionDependencyPolicy` shared by the reviewed importer and any future writer: no self reference, same subject, same exam, same source, parent independent, parent not a dependent, at most 4 dependents per parent. Cycles are impossible at depth 1 and the generic ancestor walk is specified for later. |

## Current state (verified)

- There is no dependency concept in either repository. A search of the API (`app`, `database/migrations`, `docs`) and the web (`src`) found no column, relation, type or UI for it.
- `questions` rows are flat and carry no grouping. The legacy bank in `database/data/questions.json` (1,622 questions) has no question that refers to another question by number or position. This was a text search, not a content review.
- Generation picks a random sample and shuffles it per question (`app/services/exams/exam_generation_service.ts`, `generate` and `fillFromPools`). Eligibility is `options.length >= minimum_options`. The default rule uses `minimum_options = 2` and `n_of_questions = 10` for `default`, `new`, `wrong`, `hard` and `custom`. `realistic` alone uses the subject's own rule (`exam_config.ts`), for example RCOMP with 17 questions of at least 4 options.
- Verification requires exactly `N` answers, where `N` is fixed by mode (`default`, `new`, `wrong`, `hard`: 10; `realistic`: per subject; `custom`: 5 to 50). Each question is worth `100 / N`, and unanswered questions are counted (`exam_verification_service.ts`, `questionScore` and `wrongAnswers`).
- A stored attempt (`exam_attempts.snapshot`) freezes the questions, options and correct options at generation. It exists only when the client sends `attempt_id`. Completed review enumerates snapshot questions and fails with `409` when a snapshot question has no grading or answer row (`exams_controller.ts`, `show`).
- Saved state is version 2: `questionIds` in presentation order, `answers`, `currentQuestionIndex`. The server validates only structure, uniqueness and subject membership (`exam_state_policy.ts`, `exams_controller.ts` `saveState`). Bound saves require the same question id set as the attempt.
- The web never sends `attempt_id`. A case-insensitive search for "attempt" under `src` matches only `src/lib/auth.ts`, `src/lib/server-auth.ts`, `src/lib/analytics.test.ts` and `src/services/examReview.test.ts`, none of which sends it. The web resumes by calling generation again and keeping the saved ids that happen to be returned (`src/app/(guest)/exams/[id]/answer/[mode]/page.tsx`, around the `generateExam` and `reorderByIds` calls). A random regeneration cannot reproduce a conditional exam, so resume has to move to stored attempts first.
- The web reshuffles every exam locally with a per-subject seed in `localStorage` (`src/utils/examShuffle.ts`), on the answer page and on the review page. That breaks "parent before dependent" unless conditional exams skip it.
- Answer history drives `new`, `wrong`, `hard` and the stats (`answer_questions`, `is_wrong`). The verifier writes a row for every submitted question, and an unanswered one gets a null option and `is_wrong = true`. `new` treats any row as seen, `wrong` reads the latest `is_wrong` per question and `hard` counts wrong rows. A locked dependent must therefore not create an `answer_questions` row, or it would count as seen and wrong.
- Admin `PUT /questions/:id` assigns `source` when the request carries one (`questions_controller.ts`, `update`).

## Terminology

- Parent: a question that has at least one dependent. Always independent.
- Dependent: a question with a row in `question_dependencies`.
- Unit: a parent plus the dependents selected with it for one exam.
- Slot: one entry of the generated list. An exam of `N` has `N` slots.
- Unlocked: a dependent whose parent has a selected option, or any independent question.
- Locked: a dependent whose parent has no selected option.
- Applicable: unlocked. Only applicable slots are graded.

## Decisions

### 1. How A references B

A single-parent edge from the dependent to the parent:

```text
question_dependencies
  question_id         integer  primary key, references questions(id) on delete cascade
  parent_question_id  integer  not null, references questions(id), deferrable initially deferred
  condition           varchar(20) not null default 'answered', check condition in ('answered')
  created_at, updated_at
  check question_id <> parent_question_id
  index on parent_question_id
```

- The primary key on `question_id` enforces one parent per dependent.
- The parent foreign key is `DEFERRABLE INITIALLY DEFERRED` on purpose. It blocks deleting a parent that still has dependents, and, because the check runs at commit, deleting a subject (which cascades to parents and dependents together) still works. A plain `NO ACTION` or `RESTRICT` key was tested on PostgreSQL (PGlite) and makes subject deletion fail, and `ON DELETE CASCADE` would silently delete dependents with their parent. The deferred variant passed all of: delete a parent with dependents (rejected), delete a subject, delete a dependent alone, delete a parent once it has no dependents, self reference (rejected by the check). The migration uses the Lucid/Knex `deferrable("deferred")` modifier and its test must repeat these cases on the CI PostgreSQL.
- A separate table keeps `questions` unchanged, keeps the reviewed-import audit of question columns unaffected, and lets a question become independent by deleting one row.
- Dependencies are authored only through the reviewed importer (see [Validation](#8-invalid-and-cyclic-graphs)). There is no admin edit endpoint in v1.

### 2. What unlocks a dependent

v1 has one condition: `answered`. A dependent is unlocked while its parent has a selected option, any option. Clearing the parent selection (the existing toggle in `selectAnswer`) locks the dependent again.

The `condition` column is a discriminator so later kinds are additive. Any later kind must pass the same two tests that eliminated the alternatives: it is evaluable in the browser from selected options alone, and it must not tell the student whether an answer was right before the exam is verified.

### 3. Nesting

Not allowed in v1. The policy constant is `MAX_DEPENDENCY_DEPTH = 1`:

- the parent must have no dependency row;
- a question that already has dependents cannot receive a dependency.

Reasons: transitive unlock and re-lock semantics, answer pruning and slot accounting grow with depth, and no existing question needs it. Raising the constant later needs the generic walk below and no schema change.

### 4. Exam modes

| Mode | Dependents | Notes |
| --- | --- | --- |
| `default` | yes | `N = 10` slots. |
| `realistic` | never | It must mirror the real exam format: fixed `N`, every question graded, subject penalties. |
| `new` | yes | A dependent counts as seen when it was applicable, answered or not. A locked appearance does not count. |
| `wrong` | yes | An applicable dependent left unanswered counts as wrong. A dependent in the wrong pool pulls its parent into the exam. |
| `hard` | yes | Wrong counts only come from applicable rows. |
| `custom` | yes | `N = n_of_questions`. |

Dependents are served only when all of these hold: the request is authenticated, `attempt_id` is present, and the new query parameter `conditional=true` is present. Anonymous users and older web or mobile clients never receive a dependent, so they never meet a contract they cannot render. `conditional=true` without `attempt_id` is a `422`. In `realistic` mode the parameter is accepted and has no effect.

Requests that do not receive dependents (anonymous, without `conditional=true`, and `realistic`) sample independent questions only. A dependent is never served alone, because its statement can rely on its parent. This is an intentional compatibility change, and it also affects clients that never opt in: for those requests a subject's pool shrinks by its number of dependents, and `custom` requests are limited by the same independent pool. The two fixed-size pools have different eligibility rules, so the import keeps each one servable on its own (decision 8):

- default pool: independent questions with at least 2 options, floor 10 (`default`, `new`, `wrong`, `hard`);
- realistic pool: independent questions with at least the subject's `minimum_options`, floor the subject's `realistic` size.

A floor is enforced only for a pool that was at or above it before the batch. A pool already below its floor is not blocked.

### 5. Persistence and API representation

Generation (`GET|POST /exams/generate/:subject_id`):

- new optional query `conditional: boolean`. The web calls generation with `POST` through `/api/protected`, whose proxy copies the query string unchanged (`src/lib/backend-proxy.ts`), so `attempt_id` and `conditional` need no proxy change;
- `GeneratedQuestion` gains an optional field:

```ts
type DependsOn = { question_id: number; condition: 'answered' }

type GeneratedQuestion = {
  id: number
  question: string
  exam: string
  image: string
  question_type: string
  options: { name: string; order: string }[]
  depends_on?: DependsOn
}
```

- the field is omitted for independent questions, so existing clients see no change;
- the response order is the presentation order (see decision 7).

Attempt snapshot (jsonb, no migration): each question gains `dependsOn?: { questionId: number; condition: 'answered' }` Dependency metadata is frozen at generation like options and answer keys, so a later import cannot change an in-flight exam.

An exam is conditional when at least one of its questions has a dependency. This is derived, never stored: the server checks the snapshot for `dependsOn` and the web checks the generation, recovery or review payload for `depends_on`, which is present on every dependent, locked or not. An opted-in exam in which no dependent was selected is therefore an ordinary exam on both sides: the web may apply its local reshuffle, the server accepts any order of the same question set, and no other conditional rule applies.

Recovery (`GET /exams/attempts/:id`) returns the same `depends_on` field per question. It never exposes correct options, as today.

Verification (`POST /exams/verify`): request shape is unchanged. The client still sends all `N` slots, with `selected_option` null for locked ones. The result gains an optional `not_applicable: number` (omitted when zero).

Saved state: unchanged, still `version: 2`. No locked flag is stored.

Review (`GET /exams/:id`): each item gains `locked?: true` and `depends_on?: { question_id: number }`. A locked item has `selected_option_id: null` and `is_wrong: false`. An unlocked dependent left unanswered has `selected_option_id: null`, `is_wrong: true` and no `locked` field.

### 6. Save and resume

- Conditional exams exist only as stored attempts. The web resumes with `GET /exams/attempts/:id` for the questions, dependency metadata and original order, plus `GET /exams/state` for answers, time and position. It never regenerates a conditional exam.
- Order on resume, for every stored attempt, conditional or not: `GET /exams/attempts/:id` returns the snapshot order, and the web orders the questions by the saved `questionIds` (`reorderByIds`), falling back to the snapshot order when no state was saved. It never applies the local seeded reshuffle on resume, so the restored order does not depend on a seed in `localStorage`. For a conditional attempt the saved order equals the snapshot order by the exact-order rule below, so one path serves both. Example: snapshot `[A, B, C]`, saved `[B, C, A]` and `currentQuestionIndex: 1` opens `C`.
- The set of locked questions is a pure function of `(questions, answers)`. It is recomputed on load and after every selection.
- Invariant: `answers` never contains a locked question. The client prunes the entry when a parent selection is cleared. The server, for attempt-bound saves, drops answers of locked questions instead of rejecting the save, because a client and a server can disagree for one request.
- Bound saves of a conditional attempt require `questionIds` to equal the snapshot order exactly, same ids in the same sequence; any other order is a `400`. A parent-before-dependent check is not enough: a snapshot `[parent, dependent, other]` saved as `[parent, other, dependent]` would pass it, and `currentQuestionIndex: 1` would restore the dependent instead of `other`, because recovery uses the snapshot order. Exact order also keeps units contiguous. The check applies whether `attempt_id` is sent or inferred from the active state. A different id set keeps the current `409`.
- `currentQuestionIndex` indexes the full `questionIds` list, locked slots included, so indexes stay stable. If the restored index points at a locked slot, the client moves to the nearest earlier unlocked slot.
- Pending exam progress (`answers.length / totalQuestions`) counts locked slots in the total in v1. This is a known inaccuracy, not a correctness issue. Exposing an applicable count for pending rows is an optional follow-up.

### 7. Ordering and rendering

Server order, produced by generation and kept in the snapshot:

1. Units are shuffled (the existing `shuffle`).
2. Within a unit the parent comes first, then its dependents by question id.

Rendering rules for the web:

- A locked dependent keeps its numbered bubble, rendered disabled with a lock icon, `aria-disabled` and a text alternative. Its statement and options are in the payload but are never rendered while it is locked.
- The previous and next buttons, the left and right arrow keys and `Enter` skip locked slots. The finish button appears on the last navigable slot.
- Header progress is `answered / unlocked slots`. The "not all answered" warning on submit counts only unlocked unanswered questions.
- A newly unlocked slot is announced through an `aria-live` region, with PT and EN messages.
- Conditional exams use the server order. The local seeded reshuffle runs only when no question has `depends_on`, on both the answer and review pages. Resuming a stored attempt never reshuffles: it uses the saved order (decision 6).
- Authors must write a dependent so its text does not reveal the parent's answer, because navigation stays free and the student can go back.

Scoring (server, at verification), with `applicable` the count of unlocked slots:

```text
unlocked(q)       = q has no dependsOn, or the submitted answer for q.dependsOn.questionId is non-null
applicable        = slots where unlocked
questionScore     = 100 / applicable.length
notAnswered       = applicable slots with a null selection
wrongAnswers      = applicable.length - notAnswered - correct
score             = correct * questionScore - wrongAnswers * questionScore * penalizingFactor   (penalty rules per mode unchanged)
not_applicable    = slots.length - applicable.length
```

- Answers submitted for locked slots are ignored, not rejected, so stale clients and retries stay idempotent.
- Locked slots create no `answer_questions` row. They appear in the snapshot `grading` as `{ optionId: null, isWrong: false, locked: true }`, which is what keeps review working. A locked appearance leaves the question's earlier history, and therefore its pools, unchanged.
- Every applicable slot is recorded as today, dependents included. An unlocked dependent left unanswered gets an `answer_questions` row with a null option and `is_wrong = true`, and a snapshot `grading` entry `{ optionId: null, isWrong: true }` without `locked`. In the score it is `notAnswered`: part of `applicable`, with no penalty. In history it is seen for `new`, belongs to `wrong` while that is its latest row, counts toward `hard` and counts in the stats, exactly like an unanswered independent question.
- For replay hashing, answers of locked slots are normalized to null before hashing on conditional attempts. Non-conditional attempts keep the current hash.
- `applicable >= 1` always, because a dependent is only ever generated together with its parent.

Worked examples, `100 / 9 = 11.111...`:

- `default`, 10 slots, 1 locked, 7 correct: `7 * 11.111 = 77.78`.
- `custom` with penalty `0.5`, 10 slots, 1 locked, 6 correct, 2 wrong, 1 unanswered: `6 * 11.111 - 2 * 11.111 * 0.5 = 66.67 - 11.11 = 55.56`, `wrong_answers = 9 - 1 - 6 = 2`.

Generation algorithm (all non-realistic modes, conditional requests only):

1. Eligible roots: independent eligible questions. Eligible dependents: dependents whose own options meet the minimum and whose parent is eligible.
2. Walk candidates in the existing mode priority (primary pool, then fallback pool, each shuffled). Keep one set of selected ids across both pools and skip any candidate whose id is already in it, so a question is never selected twice.
3. Independent candidate: add if a slot is free. Dependent candidate: add if its parent is already selected and a slot is free; or if its parent is not selected and two slots are free, then add parent and dependent. When the parent is visited later it is already selected and is skipped.
4. Stop at `N` slots. If candidates run out first, fail with the current "Insufficient questions" error.
5. Group into units, shuffle units, order each unit parent first, serialize.

A unit has at most 5 slots (`MAX_DEPENDENTS_PER_PARENT = 4`), equal to `MIN_CUSTOM_QUESTIONS`, so a unit always fits the smallest exam.

Requests that do not receive dependents use the existing algorithm over independent eligible questions only.

### 8. Invalid and cyclic graphs

`QuestionDependencyPolicy` runs on the resulting graph of a batch, so a batch may create a parent and its dependents together. It rejects:

1. `question == parent`;
2. different `subject_id`, `exam` or `source` between the two (this also covers stored edges of any question a batch changes, even when the entry omits `depends_on`);
3. a parent that is itself a dependent (depth > `MAX_DEPENDENCY_DEPTH`);
4. a dependent that is already a parent;
5. more than 4 dependents on a parent;
6. an unknown parent or an unknown condition.

Rules 1, 3 and 4 make a cycle impossible at depth 1. The generic check, to use when the depth constant is raised, walks the ancestors of the new parent with a visited set and a depth bound, and also rejects when the parent is in the subtree of the dependent. Both walks are bounded by `MAX_DEPENDENCY_DEPTH` and reject on revisit.

Reviewed import (`questions:import`) gets an optional entry field, always keyed by `import_key`, never by database id:

```json
{
  "import_key": "ai:rcomp:scenario-12:q2",
  "depends_on": { "import_key": "ai:rcomp:scenario-12:q1", "condition": "answered" }
}
```

- Omitted keeps the stored dependency, explicit `null` clears it (same convention as `repeated`, `in_plan`, `ref`).
- Problems appear in the dry-run report with the rest. Any problem blocks the whole batch.
- The dry-run also checks the two independent pools of every subject the batch touches, each with its own eligibility rule and floor (decision 4). It counts each pool before and after the batch, and a pool that was at or above its floor and would drop below it is a problem that blocks the batch. The counts run under the same lock as the apply step. The check is per pool because one count cannot stand for both: with 17 four-option and 5 two-option questions, attaching a four-option question as a dependent leaves 21 default-eligible questions but only 16 realistic-eligible ones.
- The apply step writes questions first, then dependency rows, in the same transaction, under the existing lock.
- The audit before and after snapshots include the dependency.
- Admin `PUT /questions/:id` does not change dependencies, and keeps rejecting option order changes, so unlock references cannot go stale.
- Admin `PUT /questions/:id` rejects with `422` a `source` that differs from the stored one when the question is a dependent or a parent. Changing one endpoint would always break the same-source rule. An omitted, null or unchanged `source` is accepted. Linked questions change source only through a reviewed batch that updates the whole unit.
- That check runs inside the update transaction: first take `LOCK TABLE questions IN ROW EXCLUSIVE MODE`, which waits for a running import (it holds `SHARE ROW EXCLUSIVE`), then lock the question row, then re-read its `source` and dependency rows before writing. A row lock alone would not wait for an import that is adding the edge.

Read-only integrity diagnostic for operators, to be added to `docs/QUESTION_IMPORT.md`:

```sql
SELECT d.question_id, d.parent_question_id
FROM question_dependencies d
JOIN questions q ON q.id = d.question_id
JOIN questions p ON p.id = d.parent_question_id
LEFT JOIN question_dependencies pd ON pd.question_id = p.id
WHERE q.subject_id <> p.subject_id
   OR q.exam <> p.exam
   OR q.source <> p.source
   OR pd.question_id IS NOT NULL;
```

## Rejected alternatives

- Unlock on a specific parent option. A client that knows which option unlocks a dependent, or sees that nothing unlocked, learns about correctness during the exam. Only `answered` is independent of correctness.
- Unlock on a correct parent answer. The API deliberately never sends correct options for an unfinished exam, and there is no per-answer round trip. Adding one changes the exam model.
- Multiple parents with AND/OR. Needs a condition language, a graph evaluator and cycle detection with no current use.
- Counting locked dependents as unanswered. It penalizes a student for a branch they were never shown.
- Dropping locked dependents from the count. The server requires exactly `N` answers, and the number of visible questions would vary with the student's actions.
- Storing locked state or a flag in saved state. It would duplicate derivable data and could disagree with `answers`.
- Columns on `questions`. A set-null foreign key cannot keep a "both columns or neither" check, and a restrict or no-action foreign key breaks subject deletion.

## Compatibility and rollout

- The API contract is additive and opt-in: existing clients receive the same payload shape and no dependents. One behavior change reaches clients that never opt in: a question that becomes a dependent leaves their pools (decision 4), guarded by the import floors. Completed history behaves as before.
- Deploy order follows `AGENTS.md`: API migration and endpoints first, smoke them, then the web.
- The web needs stored attempts before it can ship this. That prerequisite is its own issue.
- Mobile clients receive no dependents and no new fields until they send `conditional=true`. They share the independent-only pool change.
- Scoring trade-off, intentional in v1: a locked dependent leaves the denominator, while a skipped parent stays in it as unanswered, with no wrong-answer penalty. Skipping a parent the student could answer can therefore raise the score. Without a penalizing factor it pays when `k * (c + 1) > A`, where `A` is the number of applicable slots while the parent is answered (`N` minus the slots that other skipped parents already lock, so `A = N` when no other parent is skipped), `k` the number of dependents of this parent, all left blank, and `c` the correct answers among the other applicable slots. With one dependent it never pays, with more it can: in a `custom` exam of 5 slots with a parent, two dependents left blank and two other correct answers, answering the parent correctly scores `3/5 = 60%` and skipping it scores `2/3 = 66.67%`. The score reaches the scoreboard. v1 accepts this so that nobody is graded on a question that was never shown; if it is abused, the alternative is to count locked slots in the denominator.

## Test plan

API:

- Policy unit tests for each rejection rule, with a table of valid and invalid graphs.
- Migration test: apply, rollback, reapply; deleting a subject that contains a parent and its dependents succeeds; deleting a parent that still has dependents fails.
- Generation: each mode, exact `N` slots, parent before dependents, unit contiguity, `realistic` and anonymous never receive dependents, `conditional=true` without `attempt_id` is `422`.
- Generation without repeats (deterministic regression): with candidates visited in the order `[dependent, parent, X, Y, Z, W]` in a 5-slot exam, the result has 5 distinct ids (parent, dependent and three of `X`, `Y`, `Z`, `W`) and the saved-state uniqueness check passes. A question present in both the primary and the fallback pool is selected once.
- Verification: locked slots ignored, scores for the worked examples, no `answer_questions` row for locked slots, replay with stale locked answers returns the original result, non-conditional hash unchanged.
- Review: a completed conditional attempt lists every slot, locked ones with `locked: true`.
- State: bound save prunes locked answers and accepts only the snapshot order. Save and resume case: for a snapshot `[parent, dependent, other]`, saving `[parent, other, dependent]` is a `400` although the parent still comes first; saving the snapshot order with `currentQuestionIndex: 2` and recovering it restores `other`.
- Opted-in exam with no dependent (regression): generate with `conditional=true` in a subject where no dependent is selected, save the same ids in another order (accepted), resume and review. No payload has `depends_on` and the exam behaves like an ordinary one. The state endpoint returns the saved order and recovery returns the snapshot order.
- Pool boundary (regression), one case per pool and one with mixed option counts. Default pool: a subject with exactly 10 independent questions of at least 2 options, where the dry-run blocks a batch that attaches one as a dependent; with 11 the batch applies, and an anonymous `default` exam and a request without `conditional=true` return 10 independent questions and never the dependent. Realistic pool with mixed options: 17 questions of at least 4 options and 5 with 2 options, where attaching a four-option question is blocked (21 default-eligible but 16 realistic-eligible) and attaching a two-option question is accepted. Default pool below the realistic threshold: 12 two-option questions and 3 four-option ones, where the realistic pool is already below its floor and not checked, and attaching enough two-option questions to leave 9 is blocked by the default floor. The `realistic` pool excludes dependents and is sized from its own independent count.
- Skip trade-off: 5 slots, a parent with two dependents left blank and two other correct answers scores `60` with the parent answered correctly and `66.67` with the parent skipped.
- Unlocked unanswered dependent (regression): answer the parent and leave the dependent null. It counts in `applicable` as not answered; one `answer_questions` row has a null option and `is_wrong = true`; the snapshot grading has no `locked`; review lists it unanswered; `new` treats it as seen and `wrong` includes it with its parent. The same attempt with the parent unanswered writes no row for the dependent and leaves its pools unchanged.
- Admin update: changing `source` on a parent and on a dependent is a `422` and changes nothing; an unchanged or omitted `source` succeeds; an unlinked question can still change it; an update racing an import that adds the edge cannot leave mismatched sources.
- Importer: dry-run, apply and repeat, `null` clears, a cyclic or cross-subject batch blocks everything and writes no audit.

Web:

- Pure function `getLockedQuestionIds` and the selection reducer with pruning.
- Navigation skips locked slots for buttons and keys; finish button placement.
- Resume from a stored attempt restores answers, unlocks and position; a stale index on a locked slot moves back.
- Conditional exams skip the local seeded shuffle on answer and review pages.
- Resume restores the saved order: snapshot `[A, B, C]`, saved `[B, C, A]` and `currentQuestionIndex: 1` opens `C`, for an ordinary attempt and for an opted-in attempt with no dependents, with no shuffle seed in `localStorage`.
- Playwright: answer a parent, see the dependent unlock; clear it, see it lock and its answer disappear; submit with a locked slot.

## Out of scope

Option-based or correctness-based unlock, practice-mode instant feedback, depth above 1, multiple parents, an admin UI for dependencies, an applicable count on pending exams, and mobile client work.

## Issue split

The implementation is split into three tasks under the epic [antirecurso-app#107](https://github.com/Nucleo-Estudantes-Informatica-ISEP/antirecurso-app/issues/107): [antirecurso-app#83](https://github.com/Nucleo-Estudantes-Informatica-ISEP/antirecurso-app/issues/83) (prerequisite), [antirecurso-app#108](https://github.com/Nucleo-Estudantes-Informatica-ISEP/antirecurso-app/issues/108) (API) and [antirecurso-app#109](https://github.com/Nucleo-Estudantes-Informatica-ISEP/antirecurso-app/issues/109) (web). The prerequisite can start immediately. The API and web issues depend on this design being accepted.

### Prerequisite: [antirecurso-app#83](https://github.com/Nucleo-Estudantes-Informatica-ISEP/antirecurso-app/issues/83) Use stored exam attempts in the web exam flow

Description: generate authenticated exams with a client UUID `attempt_id`, send it with state saves and verification, resume through `GET /exams/attempts/:id` plus `GET /exams/state`, and handle `409` and `404` recovery responses.

Acceptance criteria:

- [ ] Authenticated generation sends `attempt_id`.
- [ ] State saves and verification carry the same `attempt_id`.
- [ ] Resume restores the original questions in the saved `questionIds` order (snapshot order when nothing was saved), without regenerating or reshuffling.
- [ ] Evicted or completed attempts (`404`, `409`) offer a new exam.
- [ ] Anonymous behavior is unchanged.
- [ ] Tests and `pnpm lint`, `typecheck`, `test`, `build` pass.

### API: [antirecurso-app#108](https://github.com/Nucleo-Estudantes-Informatica-ISEP/antirecurso-app/issues/108) Add conditional questions to persistence, generation and grading

Description: implement decisions 1 to 8 on the API side.

Acceptance criteria:

- [ ] Migration for `question_dependencies` with the constraints above, rollback tested.
- [ ] `QuestionDependencyPolicy` with the six rejection rules, covered by table tests.
- [ ] `questions:import` accepts `depends_on` by `import_key`, in dry-run, apply, repeat and audit.
- [ ] `conditional` query parameter, `depends_on` on generated and recovered questions, snapshot extended.
- [ ] Generation algorithm for all modes except `realistic`, anonymous requests unchanged. It keeps one selected-id set across the primary and fallback pools and never selects an id twice; regression with candidate order `[dependent, parent, X, Y, Z, W]` in a 5-slot exam returns 5 distinct ids.
- [ ] Requests that do not receive dependents (anonymous, without `conditional=true`, `realistic`) sample independent questions only. The import dry-run checks the default pool (at least 2 options, floor 10) and the realistic pool (subject `minimum_options`, floor its `realistic` size) separately, before and after the batch, and blocks a batch that drops a pool that was at its floor. Boundary regressions cover an anonymous request, the `realistic` pool and the mixed-option case (decision 4).
- [ ] Verification with applicable-count scoring, locked grading, canonical replay hash and `not_applicable`.
- [ ] Scoring covers the two-dependent skip case: `60` with the parent answered correctly, `66.67` with it skipped.
- [ ] An opted-in exam with no dependent is treated as ordinary; regression generates, saves in another order, resumes and reviews it.
- [ ] An unlocked unanswered dependent is recorded with a null option and `is_wrong = true`, counts as seen and wrong, and has no `locked` flag; a locked one writes no row. Regression covers both states.
- [ ] Review returns locked slots; saved state prunes locked answers.
- [ ] Bound saves of a conditional attempt require the exact snapshot order (`400` otherwise), with a save and resume case where the list is reordered and the parent still comes first.
- [ ] `PUT /questions/:id` rejects a `source` change on a parent and on a dependent (`422`), validated inside the transaction under the locks in decision 8, with tests for both endpoints.
- [ ] `docs/API.md`, `docs/DATABASE_SCHEMA.md` and `docs/QUESTION_IMPORT.md` updated, integrity query documented.

Dependencies:

- [ ] This design.

### Web: [antirecurso-app#109](https://github.com/Nucleo-Estudantes-Informatica-ISEP/antirecurso-app/issues/109) Show conditional questions in the web exam flow

Description: implement the web behavior in decisions 5 to 7.

Acceptance criteria:

- [ ] Request `conditional=true` for authenticated, attempt-based exams in non-realistic modes.
- [ ] Pure locked-set function and selection reducer that prunes dependent answers.
- [ ] Locked numeration bubbles, skipped navigation, finish button on the last unlocked slot, progress and submit warning over unlocked slots.
- [ ] `aria-live` announcement and PT and EN messages kept in sync.
- [ ] Server order kept for conditional exams on answer and review pages, and sent unchanged as `questionIds` in every state save.
- [ ] Review shows an unlocked unanswered dependent as unanswered, not as locked.
- [ ] Resume of any stored attempt uses the saved order and never the local seed.
- [ ] An opted-in exam with no `depends_on` keeps the ordinary behavior, including the local reshuffle on first render; regression generates, saves, resumes and reviews it, and asserts the exact restored question (snapshot `[A, B, C]`, saved `[B, C, A]`, index 1 opens `C`) with no shuffle seed available.
- [ ] Result page shows `not_applicable` when present; review shows locked slots.
- [ ] Vitest and Playwright tests from the test plan.

Dependencies:

- [ ] Stored attempts adopted in the web.
- [ ] API issue deployed and smoked.
