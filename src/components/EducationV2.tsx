import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { t, useLocale } from "../i18n";
import {
  getEducationCatalog,
  educationSources,
  educationCalculation,
} from "../../shared/education";
import { VError, code, money } from "./TransactionsV2";
import { Link } from "../routes";
import { Amount, readAmount } from "./Amount";
export function EducationV2({
  completedLessons,
  refresh,
  offline,
  initialLesson = "cashflow",
}: {
  completedLessons: string[];
  refresh: () => Promise<void>;
  offline: boolean;
  initialLesson?: string;
}) {
  const locale = useLocale(),
    lessons = getEducationCatalog(locale),
    selected = initialLesson,
    [recommended, setRecommended] = useState<string[]>([]),
    [stored, setStored] = useState<{
      answers: Record<string, number>;
      score: number;
      best_score: number;
      total: number;
      completed_at: string | null;
    } | null>(null),
    [answers, setAnswers] = useState<Record<string, number>>({}),
    [result, setResult] = useState<any>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const lesson = lessons.find((l) => l.id === selected)!,
    done = completedLessons.includes(selected) || !!stored?.completed_at;
  useEffect(() => {
    let active = true;
    setResult(null);
    api("/education")
      .then((d) => {
        if (!active) return;
        setRecommended(d.recommended);
        const row = d.results?.find(
          (item: { lesson_id: string }) => item.lesson_id === selected,
        );
        setStored(row ?? null);
        setAnswers(row?.answers ?? {});
      })
      .catch((e) => active && setError(code(e)));
    return () => {
      active = false;
    };
  }, [locale, completedLessons, selected]);
  async function quiz(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setResult(await api("/education/quiz", { lessonId: selected, answers }));
      await refresh();
    } catch (e) {
      setError(code(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="learn-grid">
      <aside className="panel lesson-nav">
        <h2>{t("edu.paths")}</h2>
        {["foundations", "resilience", "wealth", "decisions"].map((path) => (
          <section key={path}>
            <h3>{t(`edu.${path}`)}</h3>
            <p className="fine">
              {t("edu.progress")}:{" "}
              {
                lessons.filter(
                  (l) => l.path === path && completedLessons.includes(l.id),
                ).length
              }
              /{lessons.filter((l) => l.path === path).length}
            </p>
            {lessons
              .filter((l) => l.path === path)
              .map((l) => (
                <Link
                  className={selected === l.id ? "selected" : ""}
                  key={l.id}
                  href={`/learn/${l.id}`}
                  aria-current={selected === l.id ? "page" : undefined}
                >
                  <span>
                    <strong>{l.title}</strong>
                    <small>
                      {l.minutes} {t("edu.minutes")}{" "}
                      {completedLessons.includes(l.id) ? "✓" : ""}
                    </small>
                  </span>
                </Link>
              ))}
          </section>
        ))}
      </aside>
      <article className="panel lesson">
        <VError error={error} />
        <Link className="text-button" href="/learn">
          {t("edu.allLessons")}
        </Link>
        <h2>{lesson.title}</h2>
        <p className="fine">
          {lesson.difficulty} · {lesson.minutes} {t("edu.minutes")}
        </p>
        {recommended.includes(selected) && (
          <p className="tag">{t("edu.recommended")}</p>
        )}
        <h3>{t("edu.objectives")}</h3>
        <ul>
          {lesson.objectives.map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>
        <p className="lesson-body">{lesson.body}</p>
        <h3>{t("edu.example")}</h3>
        <p>{lesson.example}</p>
        <h3>{t("edu.exercise")}</h3>
        <p>{lesson.exercise}</p>
        {["cashflow", "buffer", "goals", "inflation", "growth"].includes(
          selected,
        ) && (
          <Exercise
            key={selected}
            kind={
              selected === "cashflow"
                ? "budget"
                : selected === "buffer"
                  ? "target"
                  : selected === "inflation"
                    ? "inflation"
                    : selected === "growth"
                      ? "growth"
                      : "goal"
            }
          />
        )}
        <h3>{t("edu.quiz")}</h3>
        <form onSubmit={quiz}>
          {lesson.questions.map((q, index) => (
            <fieldset key={q.id}>
              <legend>{q.question}</legend>
              {q.options.map((option, i) => (
                <label className="radio-option" key={i}>
                  <input
                    type="radio"
                    name={q.id}
                    checked={answers[q.id] === i}
                    onChange={() => {
                      setAnswers((a) => ({ ...a, [q.id]: i }));
                      setResult(null);
                    }}
                    required
                  />
                  {option}
                </label>
              ))}
              {result && (
                <p className="notice">
                  {result.questions[index].correct ? "✓ " : ""}
                  {q.explanation}
                </p>
              )}
            </fieldset>
          ))}
          <button
            className="button primary"
            disabled={
              busy ||
              offline ||
              Object.keys(answers).length !== lesson.questions.length
            }
          >
            {t("edu.check")}
          </button>
        </form>
        {(done || result || stored) && (
          <div className="notice good" role="status">
            {done && <p>{t("edu.complete")}</p>}
            {done && <p>{t("edu.completedKept")}</p>}
            {(result || stored) && (
              <p>
                {t("edu.latestScore", {
                  score: result?.score ?? stored?.score ?? 0,
                  total:
                    result?.total ?? stored?.total ?? lesson.questions.length,
                })}
              </p>
            )}
            {(result?.bestScore ?? stored?.best_score) !== undefined && (
              <p>
                {t("edu.bestScore", {
                  score: result?.bestScore ?? stored?.best_score,
                  total:
                    result?.total ?? stored?.total ?? lesson.questions.length,
                })}
              </p>
            )}
            {result && result.score < result.total && <p>{t("edu.retry")}</p>}
          </div>
        )}
        <Link className="text-button below" href={`/learn/${lesson.next}`}>
          {t("edu.nextLesson")}:{" "}
          {lessons.find((l) => l.id === lesson.next)?.title}
        </Link>
        <details className="lesson-reference">
          <summary>{t("edu.references")}</summary>
          <p>{t("edu.sourceNote")}</p>
          {lesson.sources.map((sourceId) => {
            const source = educationSources.find((s) => s.id === sourceId)!;
            return (
              <p key={source.id}>
                <strong>{source.institution}</strong> ·{" "}
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title}
                </a>
                <br />
                {source.published ?? t("edu.undated")} · {t("edu.accessed")}{" "}
                {source.accessed}
                <br />
                {t(`edu.${source.status}`)}
              </p>
            );
          })}
        </details>
      </article>
    </div>
  );
}
function Exercise({ kind }: { kind: string }) {
  const [result, setResult] = useState<number | null>(null),
    [error, setError] = useState("");
  function calculate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      setResult(
        educationCalculation(
          kind,
          readAmount(f.get("base")),
          kind === "budget"
            ? readAmount(f.get("factor"))
            : Number(f.get("factor")),
        ),
      );
      setError("");
    } catch {
      setError("VALIDATION_ERROR");
    }
  }
  return (
    <details>
      <summary>{t("edu.calculator")}</summary>
      <p className="fine">{t(`edu.${kind}`)}</p>
      <form onSubmit={calculate}>
        <div className="form-grid">
          <label className="field">
            <span>{t("edu.base")}</span>
            <Amount name="base" min={0} defaultValue={1_000_000} required />
          </label>
          <label className="field">
            <span>
              {t(kind === "budget" ? "edu.expenseInput" : "edu.factor")}
            </span>
            {kind === "budget" ? (
              <Amount name="factor" min={0} defaultValue={800_000} required />
            ) : (
              <input
                name="factor"
                type="number"
                min={1}
                max={120}
                step="1"
                defaultValue={
                  kind === "growth" ? 2 : kind === "inflation" ? 5 : 3
                }
                required
              />
            )}
          </label>
        </div>
        <button className="button secondary">{t("edu.calculate")}</button>
      </form>
      <VError error={error} />
      {result !== null && (
        <output className="large-money">{money(result)}</output>
      )}
    </details>
  );
}
