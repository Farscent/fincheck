import type { Express, Request } from "express";
import type { DatabaseSync } from "node:sqlite";
import type { AppDatabase } from "./database.ts";
import { z } from "zod";
import { getEducationCatalog, educationSources } from "../shared/education.ts";
import {
  COURSE_ID,
  COURSE_STEPS,
  PRACTICE_CHOICES,
  learningSuggestions,
  septemberExample,
  type PracticeState,
} from "../shared/course.ts";
import { normalizeLocale } from "../shared/locale.ts";
import { today, addDays, period } from "../shared/dates.ts";
import { DomainError } from "./domain.ts";
import { bills } from "./obligations.ts";
import { MAX_MONEY } from "../shared/finance.ts";
import type { State } from "./app.ts";

type Req = Request & { userId?: string };
type ProgressRow = {
  course_id: string;
  status: "started" | "in_progress" | "completed";
  current_step: string;
  practice_json: string | null;
  started_at: string;
  completed_at: string | null;
  updated_at: string;
};

const practiceSchema = z
  .object({
    source: z.enum(["example", "own"]),
    choice: z.enum(PRACTICE_CHOICES).optional(),
    cut: z.number().int().min(0).max(MAX_MONEY).optional(),
    repeats: z.boolean().optional(),
  })
  .strict();

export function migrateEducation(db: DatabaseSync) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS learning_results(user_id TEXT NOT NULL,lesson_id TEXT NOT NULL,answers TEXT NOT NULL,score INTEGER NOT NULL,total INTEGER NOT NULL,completed_at TEXT,updated_at TEXT NOT NULL,best_score INTEGER,PRIMARY KEY(user_id,lesson_id));
     CREATE TABLE IF NOT EXISTS learning_progress(user_id TEXT NOT NULL,course_id TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('started','in_progress','completed')),current_step TEXT NOT NULL,practice_json TEXT,started_at TEXT NOT NULL,completed_at TEXT,updated_at TEXT NOT NULL,PRIMARY KEY(user_id,course_id));`,
  );
  const columns = db.prepare("PRAGMA table_info(learning_results)").all() as {
    name: string;
  }[];
  if (!columns.some((column) => column.name === "best_score"))
    db.exec("ALTER TABLE learning_results ADD COLUMN best_score INTEGER");
  db.exec(
    "UPDATE learning_results SET best_score = score WHERE best_score IS NULL",
  );
}

function nextMonth(month: string) {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index, 1)).toISOString().slice(0, 7);
}

function earlierMonths(month: string, count: number) {
  const months: string[] = [];
  let cursor = month;
  for (let i = 0; i < count; i++) {
    cursor = period(cursor).previous;
    months.push(cursor);
  }
  return months;
}

function cashMonths(
  db: AppDatabase,
  userId: string,
  from: string,
  to: string,
) {
  return db
    .prepare(
      `SELECT substr(transaction_date, 1, 7) AS month,
        SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) AS income,
        SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END) AS expenses
       FROM transactions
       WHERE user_id=? AND voided=0 AND transaction_date>=? AND transaction_date<?
       GROUP BY month
       ORDER BY month`,
    )
    .all(userId, from, to) as {
    month: string;
    income: number;
    expenses: number;
  }[];
}

function parsePractice(value: string | null): PracticeState | null {
  if (!value) return null;
  const parsed = practiceSchema.safeParse(JSON.parse(value));
  return parsed.success ? parsed.data : null;
}

function progressView(row: ProgressRow) {
  return {
    courseId: row.course_id,
    status: row.status,
    currentStep: row.current_step,
    practice: parsePractice(row.practice_json),
    startedAt: row.started_at,
    completedAt: row.completed_at,
    updatedAt: row.updated_at,
  };
}

export function learningContext(
  db: AppDatabase,
  userId: string,
  state: State,
) {
  const current = today().slice(0, 7),
    windowStart = earlierMonths(current, 3).at(-1)!;
  const recent = cashMonths(db, userId, `${windowStart}-01`, `${current}-01`);
  const shortfall = [...recent]
    .reverse()
    .find((month) => month.expenses > month.income);
  const ownRow = db
    .prepare(
      `SELECT substr(transaction_date, 1, 7) AS month
       FROM transactions
       WHERE user_id=? AND voided=0 AND transaction_date<?
       ORDER BY transaction_date DESC LIMIT 1`,
    )
    .get(userId, `${current}-01`) as { month: string } | undefined;
  const upcoming = bills(db, userId, today(), addDays(today(), 30));
  const completedCourses = (
    db
      .prepare(
        "SELECT course_id FROM learning_progress WHERE user_id=? AND status='completed'",
      )
      .all(userId) as { course_id: string }[]
  ).map((row) => row.course_id);
  return {
    suggestions: learningSuggestions({
      completedLessons: state.completedLessons,
      completedCourses,
      recentShortfall: !!shortfall,
      unfundedBills: upcoming.reduce((sum, bill) => sum + bill.unfunded, 0),
      emergency: state.balances.emergency,
      monthlyEssentials: state.profile.monthlyEssentials,
      irregular: state.profile.incomeType === "irregular",
      hasHistory: !!ownRow,
    }),
    recentShortfall: shortfall
      ? {
          month: shortfall.month,
          netCashFlow: shortfall.income - shortfall.expenses,
        }
      : null,
    hasHistory: !!ownRow,
  };
}

export function installEducation(
  app: Express,
  db: AppDatabase,
  load: (id: string) => State,
) {
  app.get("/api/education", (req: Req, res) => {
    const state = load(req.userId!),
      locale = normalizeLocale(req.get("x-fincheck-locale")),
      context = learningContext(db, req.userId!, state);
    const ownRow = db
      .prepare(
        `SELECT substr(transaction_date, 1, 7) AS month
         FROM transactions
         WHERE user_id=? AND voided=0 AND transaction_date<?
         ORDER BY transaction_date DESC LIMIT 1`,
      )
      .get(req.userId!, `${today().slice(0, 7)}-01`) as
      { month: string } | undefined;
    const ownTotals = ownRow
      ? cashMonths(
          db,
          req.userId!,
          `${ownRow.month}-01`,
          `${nextMonth(ownRow.month)}-01`,
        )[0]
      : undefined;
    const ownMonth = ownRow
      ? {
          month: ownRow.month,
          income: ownTotals?.income ?? 0,
          expenses: ownTotals?.expenses ?? 0,
        }
      : null;
    const progress = db
      .prepare(
        "SELECT course_id,status,current_step,practice_json,started_at,completed_at,updated_at FROM learning_progress WHERE user_id=?",
      )
      .all(req.userId!) as ProgressRow[];
    const suggestions = context.suggestions;
    const exampleRows = cashMonths(
      db,
      req.userId!,
      `${septemberExample.month}-01`,
      `${nextMonth(septemberExample.month)}-01`,
    );
    res.json({
      lessons: getEducationCatalog(locale),
      sources: educationSources,
      completedLessons: state.completedLessons,
      results: (
        db
          .prepare(
            "SELECT lesson_id,answers,score,best_score,total,completed_at,updated_at FROM learning_results WHERE user_id=?",
          )
          .all(req.userId!) as {
          lesson_id: string;
          answers: string;
          score: number;
          best_score: number | null;
          total: number;
          completed_at: string | null;
          updated_at: string;
        }[]
      ).map((row) => ({
        lesson_id: row.lesson_id,
        answers: JSON.parse(row.answers) as Record<string, number>,
        score: row.score,
        best_score: row.best_score ?? row.score,
        total: row.total,
        completed_at: row.completed_at,
        updated_at: row.updated_at,
      })),
      recommended: suggestions
        .filter((item) => !item.review && item.id !== COURSE_ID)
        .map((item) => item.id),
      suggestions,
      progress: progress.map(progressView),
      recentShortfall: context.recentShortfall,
      ownMonth: ownMonth
        ? {
            month: ownMonth.month,
            income: ownMonth.income,
            expenses: ownMonth.expenses,
            netCashFlow: ownMonth.income - ownMonth.expenses,
          }
        : null,
      exampleInLedger: exampleRows.some(
        (row) => row.income > 0 || row.expenses > 0,
      ),
    });
  });

  app.post("/api/education/progress", (req: Req, res) => {
    const input = z
      .object({
        courseId: z.literal(COURSE_ID),
        step: z.enum(COURSE_STEPS),
        complete: z.boolean().optional(),
        practice: practiceSchema.optional(),
      })
      .strict()
      .parse(req.body);
    if (input.complete && input.step !== "apply")
      throw new DomainError("VALIDATION_ERROR");
    if (input.practice?.source === "own") {
      const current = today().slice(0, 7);
      const own = db
        .prepare(
          `SELECT 1 FROM transactions WHERE user_id=? AND voided=0 AND transaction_date<? LIMIT 1`,
        )
        .get(req.userId!, `${current}-01`);
      if (!own) throw new DomainError("VALIDATION_ERROR");
      if (
        input.practice.cut !== undefined &&
        input.practice.repeats === undefined
      )
        throw new DomainError("VALIDATION_ERROR");
    }
    if (input.practice?.source === "example" && input.practice.choice)
      input.practice.cut = undefined;
    const now = new Date().toISOString();
    const prior = db
      .prepare(
        "SELECT status,current_step,practice_json,started_at,completed_at FROM learning_progress WHERE user_id=? AND course_id=?",
      )
      .get(req.userId!, input.courseId) as
      | {
          status: ProgressRow["status"];
          current_step: string;
          practice_json: string | null;
          started_at: string;
          completed_at: string | null;
        }
      | undefined;
    const completedAt = prior?.completed_at ?? (input.complete ? now : null);
    const status: ProgressRow["status"] = completedAt
      ? "completed"
      : input.step === "explain" && !prior
        ? "started"
        : input.step === "explain" && prior?.status === "started"
          ? "started"
          : "in_progress";
    const practice = input.practice ? JSON.stringify(input.practice) : null;
    db.prepare(
      `INSERT INTO learning_progress (user_id,course_id,status,current_step,practice_json,started_at,completed_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(user_id,course_id) DO UPDATE SET
         status=CASE
           WHEN learning_progress.completed_at IS NOT NULL OR excluded.completed_at IS NOT NULL THEN 'completed'
           ELSE excluded.status
         END,
         current_step=excluded.current_step,
         practice_json=COALESCE(excluded.practice_json, learning_progress.practice_json),
         completed_at=COALESCE(learning_progress.completed_at, excluded.completed_at),
         updated_at=excluded.updated_at`,
    ).run(
      req.userId!,
      input.courseId,
      status,
      input.step,
      practice,
      prior?.started_at ?? now,
      completedAt,
      now,
    );
    const saved = db
      .prepare(
        "SELECT course_id,status,current_step,practice_json,started_at,completed_at,updated_at FROM learning_progress WHERE user_id=? AND course_id=?",
      )
      .get(req.userId!, input.courseId) as ProgressRow;
    res.json(progressView(saved));
  });

  app.post("/api/education/quiz", (req: Req, res) => {
    const input = z
        .object({
          lessonId: z.string().max(40),
          answers: z.record(z.string(), z.number().int().min(0).max(2)),
        })
        .strict()
        .parse(req.body),
      lesson = getEducationCatalog(
        normalizeLocale(req.get("x-fincheck-locale")),
      ).find((item) => item.id === input.lessonId);
    if (!lesson) throw new DomainError("LESSON_NOT_FOUND", 404);
    if (
      Object.keys(input.answers).length !== lesson.questions.length ||
      lesson.questions.some(
        (question) => input.answers[question.id] === undefined,
      )
    )
      throw new DomainError("VALIDATION_ERROR");
    const score = lesson.questions.filter(
        (question) => input.answers[question.id] === question.answer,
      ).length,
      completed = score === lesson.questions.length,
      now = new Date().toISOString();
    const prior = db
      .prepare(
        "SELECT score,best_score,completed_at FROM learning_results WHERE user_id=? AND lesson_id=?",
      )
      .get(req.userId!, lesson.id) as
      | {
          score: number;
          best_score: number | null;
          completed_at: string | null;
        }
      | undefined;
    const bestScore = Math.max(
      prior?.best_score ?? prior?.score ?? score,
      score,
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        `INSERT INTO learning_results (user_id,lesson_id,answers,score,total,completed_at,updated_at,best_score)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(user_id,lesson_id) DO UPDATE SET
           answers=excluded.answers,
           score=excluded.score,
           total=excluded.total,
           completed_at=COALESCE(learning_results.completed_at, excluded.completed_at),
           updated_at=excluded.updated_at,
            best_score=${db.dialect === "postgres" ? "GREATEST" : "MAX"}(COALESCE(learning_results.best_score, learning_results.score), excluded.score)`,
      ).run(
        req.userId!,
        lesson.id,
        JSON.stringify(input.answers),
        score,
        lesson.questions.length,
        completed ? now : null,
        now,
        bestScore,
      );
      if (completed) {
        const state = load(req.userId!);
        state.completedLessons = [
          ...new Set([...state.completedLessons, lesson.id]),
        ];
        db.prepare("UPDATE accounts SET state=? WHERE user_id=?").run(
          JSON.stringify(state),
          req.userId!,
        );
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    res.json({
      score,
      total: lesson.questions.length,
      completed,
      previouslyCompleted: !!prior?.completed_at || completed,
      bestScore,
      next: lesson.next,
      questions: lesson.questions.map((question) => ({
        id: question.id,
        correct: input.answers[question.id] === question.answer,
        answer: question.answer,
        explanation: question.explanation,
      })),
    });
  });
}
