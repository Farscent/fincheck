import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import id from "../src/i18n/locales/id/ui.json";
import en from "../src/i18n/locales/en/ui.json";
import idEducation from "../shared/locales/id/education.json";
import enEducation from "../shared/locales/en/education.json";
import idFinance from "../shared/locales/id/finance.json";
import enFinance from "../shared/locales/en/finance.json";
import { getLessons, lessonDefinitions } from "../shared/lessons.ts";
import {
  formatMoney,
  formatDate,
  normalizeLocale,
  interpolate,
} from "../shared/locale.ts";
import { allocate, explain, type Snapshot } from "../shared/finance.ts";
import { ports } from "../shared/config.ts";
test("all dictionaries match including interpolation variables", () => {
  for (const [left, right] of [
    [id, en],
    [idFinance, enFinance],
  ] as const) {
    assert.deepEqual(Object.keys(left).sort(), Object.keys(right).sort());
    for (const key of Object.keys(left)) {
      const a = (left as Record<string, string>)[key],
        b = (right as Record<string, string>)[key];
      assert.ok(a.trim() && b.trim(), key);
      assert.deepEqual(
        [...a.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort(),
        [...b.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort(),
        key,
      );
    }
  }
  assert.deepEqual(Object.keys(idEducation), Object.keys(enEducation));
  for (const key of Object.keys(idEducation) as (keyof typeof idEducation)[])
    assert.deepEqual(
      Object.keys(idEducation[key]).sort(),
      Object.keys(enEducation[key]).sort(),
    );
});
test("every static UI translation call is present in both catalogs", () => {
  const paths = [
    "src/App.tsx",
    "src/components/EducationV2.tsx",
    "src/components/Learn.tsx",
    "src/components/LanguageSwitcher.tsx",
    "src/components/Amount.tsx",
    "src/i18n/validation.ts",
  ];
  for (const path of paths)
    for (const match of readFileSync(path, "utf8").matchAll(
      /\bt\(["']([^"']+)["']/g,
    )) {
      const key = match[1];
      assert.ok(key in id || `${key}_other` in id, `${path}: ${key}`);
      assert.ok(key in en || `${key}_other` in en, `${path}: ${key}`);
    }
});
test("locale formatting remains IDR, preserves raw values and defaults to Indonesian", () => {
  assert.equal(normalizeLocale(undefined), "id-ID");
  assert.equal(normalizeLocale("en-US"), "en-US");
  assert.match(formatMoney(3_000_000, "id-ID"), /Rp.*3\.000\.000/);
  assert.match(formatMoney(3_000_000, "en-US"), /IDR.*3,000,000/);
  assert.notEqual(
    formatDate("2027-08-01", "id-ID"),
    formatDate("2027-08-01", "en-US"),
  );
  assert.equal(interpolate("Hi {{name}}", { name: "Ayu" }), "Hi Ayu");
});
test("lesson meaning, answer index and progress identifiers are locale independent", () => {
  const a = getLessons("id-ID"),
    b = getLessons("en-US");
  assert.equal(a.length, 4);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].id, b[i].id);
    assert.equal(a[i].answer, b[i].answer);
    assert.equal(a[i].options.length, b[i].options.length);
    assert.notEqual(a[i].title, b[i].title);
    assert.ok(b[i].objective && b[i].explanation && b[i].definition);
    assert.equal(a[i].answer, lessonDefinitions[i].answer);
  }
});
test("localized explanations never change allocation arithmetic", () => {
  const state: Snapshot = {
    profile: {
      name: "Ayu",
      monthlyEssentials: 3_000_000,
      emergencyMonths: 3,
      incomeType: "irregular",
      horizonDays: 30,
    },
    balances: { essentials: 0, emergency: 0, flexible: 0 },
    goals: [],
  };
  const before = JSON.stringify(state),
    plan = allocate(state, 1_000_000, 30);
  assert.match(explain(plan, "en-US"), /shortfall/);
  assert.match(explain(plan, "id-ID"), /Kekurangan/);
  assert.equal(JSON.stringify(state), before);
  assert.equal(plan.shortfall, 2_000_000);
});
test("ports have one validated source for backend and proxy", () => {
  assert.deepEqual(ports({ PORT: "3101", FRONTEND_PORT: "5180" }), {
    apiPort: 3101,
    webPort: 5180,
  });
  assert.deepEqual(ports({}), { apiPort: 3001, webPort: 5173 });
  for (const value of ["abc", "0", "65536", "3.1"])
    assert.throws(() => ports({ PORT: value }));
  assert.throws(() => ports({ PORT: "5173" }));
});
test("FinCheck PWA branding and both manifest languages match", () => {
  for (const file of [
    "public/manifest.webmanifest",
    "public/manifest-en.webmanifest",
  ]) {
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(manifest.short_name, "FinCheck");
    assert.match(manifest.name, /Financial Check/);
    assert.equal(manifest.id, "/");
    assert.equal(manifest.icons.length, 3);
  }
  assert.match(readFileSync("index.html", "utf8"), /<title>FinCheck/);
  assert.match(readFileSync("public/icon.svg", "utf8"), /path/);
});
