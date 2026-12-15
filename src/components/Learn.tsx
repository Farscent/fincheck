import { useEffect, useState } from "react";
import { api } from "../api";
import { t, useLocale } from "../i18n";
import { Link, navigate } from "../routes";
import { getEducationCatalog } from "../../shared/education";
import {
  COURSE_ID,
  COURSE_STEPS,
  PRACTICE_CHOICES,
  courseCopy,
  coursePath,
  courseSandbox,
  isCourseStep,
  ownFigureSandbox,
  septemberExample,
  suggestionHref,
  type CourseStep,
  type PracticeState,
  type SandboxResult,
  type Suggestion,
} from "../../shared/course";
import { Amount, VError, code, money } from "./UX";

type Progress = {
  courseId: string;
  status: "started" | "in_progress" | "completed";
  currentStep: string;
  practice: PracticeState | null;
  completedAt: string | null;
};
type EducationPayload = {
  suggestions: Suggestion[];
  progress: Progress[];
  recentShortfall: { month: string; netCashFlow: number } | null;
  ownMonth: {
    month: string;
    income: number;
    expenses: number;
    netCashFlow: number;
  } | null;
  exampleInLedger: boolean;
};

const paths = ["foundations", "resilience", "wealth", "decisions"] as const;

function monthLabel(month: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

function useEducation() {
  const locale = useLocale();
  const [data, setData] = useState<EducationPayload | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<EducationPayload>("/education")
      .then((value) => active && setData(value))
      .catch((reason) => active && setError(code(reason)));
    return () => {
      active = false;
    };
  }, [locale]);
  return { data, error, setError, locale };
}

export function LearnLibrary({
  completedLessons,
}: {
  completedLessons: string[];
}) {
  const { data, error, locale } = useEducation();
  const lessons = getEducationCatalog(locale);
  const copy = courseCopy(locale);
  const suggestion = data?.suggestions[0];
  const course = data?.progress.find((row) => row.courseId === COURSE_ID);
  const resume = isCourseStep(course?.currentStep)
    ? course.currentStep
    : "explain";
  return (
    <div className="learn-library">
      <VError error={error} />
      <section className="panel learn-suggest">
        <p className="tag">{t("edu.suggested")}</p>
        <h2>
          {suggestion?.id === COURSE_ID
            ? copy.title
            : (lessons.find((lesson) => lesson.id === suggestion?.id)?.title ??
              copy.title)}
        </h2>
        <p>
          {suggestion
            ? t(`edu.reason.${suggestion.reason}`)
            : t("edu.libraryPrompt")}
        </p>
        {data?.recentShortfall && suggestion?.reason === "recent-shortfall" && (
          <p className="fine">
            {monthLabel(data.recentShortfall.month, locale)} ·{" "}
            {money(data.recentShortfall.netCashFlow)}
          </p>
        )}
        <Link
          className="button primary"
          href={suggestion ? suggestionHref(suggestion.id) : coursePath()}
        >
          {suggestion?.review
            ? t("edu.review")
            : course &&
                course.status !== "completed" &&
                suggestion?.id === COURSE_ID
              ? t("edu.resume")
              : t("edu.startCourse")}
        </Link>
      </section>
      {course && course.status !== "completed" && (
        <section className="panel">
          <h2>{t("edu.continueCourse")}</h2>
          <p className="fine">
            {course.status === "started"
              ? t("edu.notStarted")
              : t("edu.inProgress")}
          </p>
          <Link className="button secondary" href={coursePath(resume)}>
            {t("edu.resume")}
          </Link>
        </section>
      )}
      <div className="path-cards">
        {paths.map((path) => {
          const group = lessons.filter((lesson) => lesson.path === path);
          const done = group.filter((lesson) =>
            completedLessons.includes(lesson.id),
          ).length;
          const next =
            group.find((lesson) => !completedLessons.includes(lesson.id)) ??
            group[0];
          return (
            <section className="panel" key={path}>
              <h3>{t(`edu.${path}`)}</h3>
              <p className="fine">
                {t("edu.progress")}: {done}/{group.length}
              </p>
              <Link className="text-button" href={`/learn/${next.id}`}>
                {t("edu.openPath")}
              </Link>
            </section>
          );
        })}
      </div>
      <aside className="panel lesson-nav">
        <h2>{t("edu.paths")}</h2>
        {paths.map((path) => (
          <section key={path}>
            <h3>{t(`edu.${path}`)}</h3>
            {lessons
              .filter((lesson) => lesson.path === path)
              .map((lesson) => (
                <Link key={lesson.id} href={`/learn/${lesson.id}`}>
                  <span>
                    <strong>{lesson.title}</strong>
                    <small>
                      {lesson.minutes} {t("edu.minutes")}{" "}
                      {completedLessons.includes(lesson.id) ? "✓" : ""}
                    </small>
                  </span>
                </Link>
              ))}
          </section>
        ))}
      </aside>
    </div>
  );
}

export function CourseView({
  step,
  offline,
}: {
  step?: string;
  offline: boolean;
}) {
  const { data, error, setError, locale } = useEducation();
  const copy = courseCopy(locale);
  const current = isCourseStep(step) ? step : undefined;
  const [practice, setPractice] = useState<PracticeState>({
    source: "example",
  });
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  const row = data?.progress.find((item) => item.courseId === COURSE_ID);
  useEffect(() => {
    if (row?.practice) setPractice(row.practice);
    if (row?.status === "completed") setFinished(true);
  }, [row?.practice, row?.status]);
  useEffect(() => {
    if (!data || current) return;
    const saved = data.progress.find((item) => item.courseId === COURSE_ID);
    navigate(
      coursePath(
        isCourseStep(saved?.currentStep) ? saved.currentStep : "explain",
      ),
      { replace: true },
    );
  }, [data, current]);
  useEffect(() => {
    if (!current || offline || !data) return;
    let active = true;
    api("/education/progress", { courseId: COURSE_ID, step: current }).catch(
      (reason) => active && setError(code(reason)),
    );
    return () => {
      active = false;
    };
  }, [current, offline, data]);
  async function savePractice(next: PracticeState) {
    setPractice(next);
    if (offline) return;
    setBusy(true);
    setError("");
    try {
      await api("/education/progress", {
        courseId: COURSE_ID,
        step: "practice",
        practice: next,
      });
    } catch (reason) {
      setError(code(reason));
    } finally {
      setBusy(false);
    }
  }
  async function finish() {
    setBusy(true);
    setError("");
    try {
      await api("/education/progress", {
        courseId: COURSE_ID,
        step: "apply",
        complete: true,
      });
      setFinished(true);
    } catch (reason) {
      setError(code(reason));
    } finally {
      setBusy(false);
    }
  }
  if (!current) return <VError error={error} />;
  const index = COURSE_STEPS.indexOf(current);
  const previous = COURSE_STEPS[index - 1];
  const next = COURSE_STEPS[index + 1];
  return (
    <article className="panel lesson course">
      <Link className="text-button" href="/learn">
        {t("edu.allLessons")}
      </Link>
      <h2>{copy.title}</h2>
      <p className="fine">{copy.summary}</p>
      <VError error={error} />
      <ol className="course-steps">
        {COURSE_STEPS.map((item, number) => (
          <li key={item}>
            <Link
              href={coursePath(item)}
              aria-current={item === current ? "step" : undefined}
            >
              <span>
                {number + 1}. {copy.steps[item].title}
              </span>
            </Link>
          </li>
        ))}
      </ol>
      <Step
        step={current}
        copy={copy}
        locale={locale}
        data={data}
        practice={practice}
        offline={offline}
        busy={busy}
        finished={finished}
        savePractice={savePractice}
        finish={finish}
      />
      <div className="course-nav">
        {previous && (
          <Link className="button secondary" href={coursePath(previous)}>
            {t("edu.previousStep")}
          </Link>
        )}
        {next && (
          <Link className="button primary" href={coursePath(next)}>
            {t("edu.nextStep")}
          </Link>
        )}
      </div>
    </article>
  );
}

function Step({
  step,
  copy,
  locale,
  data,
  practice,
  offline,
  busy,
  finished,
  savePractice,
  finish,
}: {
  step: CourseStep;
  copy: ReturnType<typeof courseCopy>;
  locale: ReturnType<typeof useLocale>;
  data: EducationPayload | null;
  practice: PracticeState;
  offline: boolean;
  busy: boolean;
  finished: boolean;
  savePractice: (next: PracticeState) => Promise<void>;
  finish: () => Promise<void>;
}) {
  if (step === "explain") {
    const text = copy.steps.explain;
    return (
      <section>
        <h3>{text.title}</h3>
        <p className="lesson-body">{text.body}</p>
        <ul>
          {text.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <p className="notice">{t("edu.exampleLabel")}</p>
      </section>
    );
  }
  if (step === "demonstrate") {
    const text = copy.steps.demonstrate;
    return (
      <Demonstrate
        title={text.title}
        body={text.body}
        copy={copy}
        locale={locale}
        data={data}
        practice={practice}
        offline={offline}
        savePractice={savePractice}
      />
    );
  }
  if (step === "practice") {
    const text = copy.steps.practice;
    return (
      <Practice
        title={text.title}
        body={text.body}
        choices={text.choices}
        data={data}
        practice={practice}
        busy={busy}
        savePractice={savePractice}
      />
    );
  }
  if (step === "feedback")
    return (
      <Feedback
        title={copy.steps.feedback.title}
        copy={copy}
        data={data}
        practice={practice}
      />
    );
  const text = copy.steps.apply;
  return (
    <Apply
      title={text.title}
      body={text.body}
      data={data}
      practice={practice}
      offline={offline}
      busy={busy}
      finished={finished}
      finish={finish}
    />
  );
}

function Demonstrate({
  title,
  body,
  copy,
  locale,
  data,
  practice,
  offline,
  savePractice,
}: {
  title: string;
  body: string;
  copy: ReturnType<typeof courseCopy>;
  locale: string;
  data: EducationPayload | null;
  practice: PracticeState;
  offline: boolean;
  savePractice: (next: PracticeState) => Promise<void>;
}) {
  const own = data?.ownMonth;
  return (
    <section>
      <h3>{title}</h3>
      <p className="lesson-body">{body}</p>
      <fieldset>
        <legend>{t("edu.source")}</legend>
        <label className="radio-option">
          <input
            type="radio"
            name="source"
            checked={practice.source !== "own"}
            onChange={() => savePractice({ source: "example" })}
          />
          {t("edu.exampleLabel")}
        </label>
        <label className="radio-option">
          <input
            type="radio"
            name="source"
            checked={practice.source === "own"}
            disabled={!own || offline}
            onChange={() => own && savePractice({ source: "own" })}
          />
          {t("edu.ownFigures")}
        </label>
        {!own && <p className="fine">{t("edu.ownUnavailable")}</p>}
      </fieldset>
      {practice.source === "own" && own ? (
        <Totals
          label={t("edu.ownFigures")}
          month={monthLabel(own.month, locale)}
          income={own.income}
          expenses={own.expenses}
          net={own.netCashFlow}
        />
      ) : (
        <>
          <p className="notice">{t("edu.exampleLabel")}</p>
          <Totals
            label={t("edu.exampleLabel")}
            month={monthLabel(septemberExample.month, locale)}
            income={septemberExample.income}
            expenses={septemberExample.expenses}
            net={septemberExample.income - septemberExample.expenses}
          />
          <div className="course-groups">
            <Group
              title={t("edu.repeat")}
              rows={septemberExample.repeat}
              labels={copy.groups}
            />
            <Group
              title={t("edu.occasional")}
              rows={septemberExample.occasional}
              labels={copy.groups}
            />
          </div>
        </>
      )}
    </section>
  );
}

function Practice({
  title,
  body,
  choices,
  data,
  practice,
  busy,
  savePractice,
}: {
  title: string;
  body: string;
  choices: ReturnType<typeof courseCopy>["steps"]["practice"]["choices"];
  data: EducationPayload | null;
  practice: PracticeState;
  busy: boolean;
  savePractice: (next: PracticeState) => Promise<void>;
}) {
  const [cut, setCut] = useState(String(practice.cut ?? ""));
  const [repeats, setRepeats] = useState(practice.repeats ?? false);
  const [localError, setLocalError] = useState("");
  const own = practice.source === "own" ? data?.ownMonth : null;
  const result = resultFor(practice, data);
  return (
    <section>
      <h3>{title}</h3>
      <p>{body}</p>
      <p className="notice">{t("edu.sandboxNote")}</p>
      {own ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const amount = Number(cut);
            if (
              !Number.isSafeInteger(amount) ||
              amount < 0 ||
              amount > own.expenses
            ) {
              setLocalError("VALIDATION_ERROR");
              return;
            }
            setLocalError("");
            savePractice({ source: "own", cut: amount, repeats });
          }}
        >
          <label className="field">
            <span>{t("edu.cutAmount")}</span>
            <Amount
              value={cut}
              onChange={setCut}
              min={0}
              max={own.expenses}
              required
            />
          </label>
          <label className="radio-option">
            <input
              type="checkbox"
              checked={repeats}
              onChange={(event) => setRepeats(event.target.checked)}
            />
            {t("edu.repeats")}
          </label>
          <button className="button secondary" disabled={busy}>
            {t("edu.showEffect")}
          </button>
          <VError error={localError} />
        </form>
      ) : (
        <fieldset>
          <legend>{t("edu.choice")}</legend>
          {PRACTICE_CHOICES.map((choice) => (
            <label className="radio-option course-choice" key={choice}>
              <input
                type="radio"
                name="choice"
                checked={practice.choice === choice}
                onChange={() => savePractice({ source: "example", choice })}
              />
              <span>
                <strong>{choices[choice].label}</strong>
                <small>{choices[choice].detail}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {result && <Effect result={result} />}
    </section>
  );
}

function Feedback({
  title,
  copy,
  data,
  practice,
}: {
  title: string;
  copy: ReturnType<typeof courseCopy>;
  data: EducationPayload | null;
  practice: PracticeState;
}) {
  const result = resultFor(practice, data);
  const text = copy.steps.feedback;
  const explanation =
    practice.source === "own"
      ? result && result.uncovered === 0
        ? text.ownCovered
        : text.ownShort
      : practice.choice
        ? text[practice.choice]
        : "";
  return (
    <section>
      <h3>{title}</h3>
      {explanation ? (
        <p className="lesson-body">{explanation}</p>
      ) : (
        <p>
          {t("edu.practiceNeeded")}{" "}
          <Link href={coursePath("practice")}>{t("edu.previousStep")}</Link>
        </p>
      )}
      {practice.source === "own" && practice.repeats && (
        <p>{text.ownRepeats}</p>
      )}
      {result && <Effect result={result} />}
    </section>
  );
}

function Apply({
  title,
  body,
  data,
  practice,
  offline,
  busy,
  finished,
  finish,
}: {
  title: string;
  body: string;
  data: EducationPayload | null;
  practice: PracticeState;
  offline: boolean;
  busy: boolean;
  finished: boolean;
  finish: () => Promise<void>;
}) {
  const own = practice.source === "own" ? data?.ownMonth : null;
  const month = own?.month ?? septemberExample.month;
  const inLedger = own ? true : !!data?.exampleInLedger;
  return (
    <section>
      <h3>{title}</h3>
      <p className="lesson-body">{body}</p>
      <p className="notice">{t("edu.sandboxNote")}</p>
      {!own && !inLedger && <p>{t("edu.exampleNotInLedger")}</p>}
      <div className="course-nav">
        {inLedger && (
          <Link
            className="button secondary"
            href={`/transactions?month=${month}`}
          >
            {t("edu.openMonth")}
          </Link>
        )}
        {inLedger && (
          <Link
            className="button secondary"
            href={`/analytics?year=${month.slice(0, 4)}`}
          >
            {t("edu.openAnalytics")}
          </Link>
        )}
        <Link className="button secondary" href="/plan">
          {t("edu.previewPlan")}
        </Link>
      </div>
      <button
        className="button primary"
        type="button"
        disabled={offline || busy || finished}
        onClick={() => finish()}
      >
        {t("edu.finishCourse")}
      </button>
      {finished && (
        <p className="notice good" role="status">
          {t("edu.finished")}
        </p>
      )}
    </section>
  );
}

function Totals({
  label,
  month,
  income,
  expenses,
  net,
}: {
  label: string;
  month: string;
  income: number;
  expenses: number;
  net: number;
}) {
  return (
    <dl className="course-figures">
      <div>
        <dt>{month}</dt>
        <dd className="fine">{label}</dd>
      </div>
      <div>
        <dt>{t("edu.income")}</dt>
        <dd>{money(income)}</dd>
      </div>
      <div>
        <dt>{t("edu.expenses")}</dt>
        <dd>{money(expenses)}</dd>
      </div>
      <div>
        <dt>{net < 0 ? t("edu.shortfall") : t("edu.surplus")}</dt>
        <dd>{money(Math.abs(net))}</dd>
      </div>
    </dl>
  );
}

function Group({
  title,
  rows,
  labels,
}: {
  title: string;
  rows: readonly { id: string; amount: number }[];
  labels: Record<string, string>;
}) {
  return (
    <section>
      <h3>{title}</h3>
      <ul className="course-lines">
        {rows.map((row) => (
          <li key={row.id}>
            <span>{labels[row.id]}</span>
            <strong>{money(row.amount)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Effect({ result }: { result: SandboxResult }) {
  const pattern = room(result.nextIfPatternReturns);
  const repeat = room(result.nextIfRepeatOnly);
  return (
    <div className="course-effect" role="status">
      <p className="fine">{t("edu.assumptionAllowance")}</p>
      <p className="fine">{t("edu.assumptionNotPosted")}</p>
      <p className="fine">{t("edu.assumptionOccasional")}</p>
      <dl className="course-figures">
        <div>
          <dt>{t("edu.thisMonth")}</dt>
          <dd>
            {money(result.uncovered || result.surplus)}{" "}
            <span>
              {result.uncovered ? t("edu.uncovered") : t("edu.surplus")}
            </span>
          </dd>
        </div>
        <div>
          <dt>{t("edu.nextRepeatOnly")}</dt>
          <dd>
            {money(repeat.amount)} <span>{t(repeat.label)}</span>
          </dd>
        </div>
        <div>
          <dt>{t("edu.nextPattern")}</dt>
          <dd>
            {money(pattern.amount)} <span>{t(pattern.label)}</span>
          </dd>
        </div>
      </dl>
    </div>
  );
}

function room(value: number) {
  return value < 0
    ? { label: "edu.uncovered", amount: -value }
    : { label: "edu.room", amount: value };
}

function resultFor(
  practice: PracticeState,
  data: EducationPayload | null,
): SandboxResult | null {
  if (practice.source === "own") {
    const own = data?.ownMonth;
    if (!own || practice.cut === undefined || practice.repeats === undefined)
      return null;
    try {
      return ownFigureSandbox({
        income: own.income,
        expenses: own.expenses,
        cut: practice.cut,
        repeats: practice.repeats,
      });
    } catch {
      return null;
    }
  }
  return practice.choice ? courseSandbox(practice.choice) : null;
}
