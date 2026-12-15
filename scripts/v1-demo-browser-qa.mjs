import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const base = new URL(process.env.QA_BASE_URL);
assert.ok(
  ["127.0.0.1", "localhost"].includes(base.hostname) ||
    (base.protocol === "https:" && process.env.QA_ALLOW_PUBLIC === "1"),
);
const { chromium } = await import(
  pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
);
const browser = await chromium.launch({ channel: "chrome" });
const observations = {};
function observe(kind, duration) {
  (observations[kind] ??= []).push(Math.round(duration));
}
try {
  for (const [language, locale, width] of [
    ["en", "en-US", 1440],
    ["id", "id-ID", 390],
  ]) {
    const T = JSON.parse(
      readFileSync(`src/i18n/locales/${language}/ui.json`, "utf8"),
    );
    const context = await browser.newContext({
      viewport: { width, height: 940 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (/ollama|dashscope|:11434/.test(request.url()))
        errors.push("Unexpected inference request");
    });
    page.on("requestfinished", (request) => {
      const path = new URL(request.url()).pathname;
      const kind = {
        "/api/insights": "dashboard insights API",
        "/api/income/confirm": "income save API",
        "/api/movements": "expense save API",
      }[path];
      if (kind) observe(kind, request.timing().responseEnd);
    });
    await page.addInitScript(
      (value) => localStorage.setItem("fincheck.locale", value),
      locale,
    );
    const button = (key, root = page) =>
      root.getByRole("button", { name: T[key], exact: true });
    const field = (key, root = page) =>
      root.getByLabel(T[key], { exact: true });
    async function state() {
      const response = await context.request.get(
        new URL("/api/state", base).href,
      );
      const body = await response.json();
      assert.equal(response.ok(), true, JSON.stringify(body));
      return body.data;
    }
    async function waitAnswer(action) {
      const started = performance.now();
      const pending = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/copilot/answer") &&
          response.request().method() === "POST",
      );
      await action();
      const response = await pending;
      const payload = await response.json();
      assert.ok(response.ok(), JSON.stringify(payload));
      const intent = payload.data.intent;
      observe(
        intent === "education"
          ? "education answer"
          : intent === "purchase"
            ? "purchase simulation"
            : "personal query",
        performance.now() - started,
      );
      return payload.data;
    }
    await page.goto(base.href);
    const availability = await context.request.get(
      new URL("/api/availability", base).href,
    );
    assert.equal((await availability.json()).data.demo, true);
    await page
      .locator(".studio-public-actions")
      .getByRole("link", { name: T["demo.try"], exact: true })
      .click();
    const opening = performance.now();
    await button("demo.try").click();
    await page.waitForURL("**/dashboard");
    const initial = await state();
    assert.equal(initial.demo, true);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page
      .getByRole("heading", { name: T["insights.heading"], exact: true })
      .waitFor();
    observe(
      "demo dashboard through first insights",
      performance.now() - opening,
    );
    await button("ux.addTransaction").click();
    const entry = page.locator(".ux-form-page");
    await button("ui.income", entry).click();
    await field("v2.amount", entry).fill("3000000");
    await field("v2.optionalDescription", entry).fill("V1 demo browser income");
    await button("ux.previewAllocation", entry).click();
    await button("ux.customize", entry).click();
    for (const allocation of await entry
      .locator(".ux-inline-field input")
      .all())
      await allocation.fill("");
    await entry
      .locator(".ux-inline-field")
      .filter({ hasText: T["v2.essentials"] })
      .getByRole("textbox")
      .fill("2200000");
    await entry
      .locator(".ux-inline-field")
      .filter({ hasText: T["v2.flexible"] })
      .getByRole("textbox")
      .fill("600000");
    const acknowledge = entry.getByRole("checkbox", {
      name: T["ux.acceptImpact"],
      exact: true,
    });
    if (await acknowledge.isVisible()) await acknowledge.check();
    const incomePending = page.waitForResponse((response) =>
      response.url().endsWith("/api/income/confirm"),
    );
    await button("ux.saveTransaction", entry).click();
    const income = await incomePending;
    assert.ok(income.ok(), await income.text());
    await entry.waitFor({ state: "hidden" });
    assert.equal(
      (await state()).balances.unallocated,
      initial.balances.unallocated + 200000,
    );
    await button("ux.addTransaction").click();
    await field("v2.amount", entry).pressSequentially("40000");
    await field("v2.optionalDescription", entry).fill("V1 demo browser record");
    await button("ux.saveTransaction", entry).click();
    await entry.waitFor({ state: "hidden" });
    assert.equal((await state()).revision, initial.revision + 2);
    await page.goto(new URL("/transactions", base).href);
    await page.getByText("V1 demo browser record", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("V1 demo browser record", { exact: true }).waitFor();
    const actions = (name) =>
      page.getByRole("button", {
        name: T["ux.itemActions"].replace("{{name}}", name),
        exact: true,
      });
    const menu = (key) =>
      page.getByRole("menuitem", { name: T[key], exact: true });
    await actions("V1 demo browser record").click();
    await menu("ux.edit").click();
    await field("v2.optionalDescription", entry).fill("V1 edited receipt");
    await button("ui.save_changes", entry).click();
    await entry.waitFor({ state: "hidden" });
    await actions("V1 edited receipt").click();
    await menu("ux.delete").click();
    const dialog = page.getByRole("dialog");
    await button("ux.delete", dialog).click();
    await dialog.waitFor({ state: "hidden" });
    await page
      .getByText("V1 edited receipt", { exact: true })
      .waitFor({ state: "hidden" });

    await page.goto(new URL("/goals", base).href);
    await button("ux.addGoal").click();
    await field("v2.goalName", entry).fill("V1 demo goal");
    await field("v2.goalTarget", entry).fill("500000");
    await button("ui.save_goal", entry).click();
    await entry.waitFor({ state: "hidden" });
    const goal = page
      .locator("article.ux-goal")
      .filter({ hasText: "V1 demo goal" });
    await button("ux.addSavings", goal).click();
    await field("v2.amount", entry).fill("75000");
    await button("ux.addSavings", entry).click();
    await entry.waitFor({ state: "hidden" });
    await actions("V1 demo goal").click();
    await menu("ux.edit").click();
    await field("v2.goalName", entry).fill("V1 edited goal");
    await button("ui.save_goal", entry).click();
    await entry.waitFor({ state: "hidden" });
    const saved = await state();
    assert.equal(
      saved.goals.find((item) => item.name === "V1 edited goal").saved,
      75000,
    );
    await actions("V1 edited goal").click();
    await menu("ux.delete").click();
    await button("ux.deleteGoal", dialog).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      (await state()).balances.unallocated,
      saved.balances.unallocated + 75000,
    );

    await page.goto(new URL("/assistant", base).href);
    const question = field("copilot.question");
    const ask = button("ux.ask", page.locator(".copilot-main > form").first());
    await page
      .getByRole("checkbox", { name: T["copilot.useRecords"], exact: true })
      .check();
    await question.fill(
      language === "en"
        ? "How much did I spend on food?"
        : "Berapa pengeluaran makan saya?",
    );
    assert.equal((await waitAnswer(() => ask.click())).clarification, "period");
    const lastMonth = await waitAnswer(() =>
      button("copilot.lastMonth").click(),
    );
    assert.equal(lastMonth.result.metrics[0].value, 300000);
    await question.fill(
      language === "en" ? "And transportation?" : "Dan transportasi?",
    );
    assert.equal(
      (await waitAnswer(() => ask.click())).result.metrics[0].value,
      150000,
    );
    await question.fill(
      language === "en" ? "How to save money?" : "Gimana cara nabung?",
    );
    assert.equal(
      (await waitAnswer(() => ask.click())).sources[0].id,
      "ojk9-saving-habit-2019",
    );
    const source = page
      .getByRole("log")
      .getByRole("link", { name: "Buku 9 – Perencanaan Keuangan" })
      .first();
    assert.match(await source.getAttribute("href"), /ojk\.go\.id.*#page=/);
    await question.fill(
      language === "en" ? "Can I afford a car?" : "Bisa beli mobil?",
    );
    assert.equal((await waitAnswer(() => ask.click())).clarification, "amount");
    const amountForm = page.locator(".copilot-main > form").last();
    await field("copilot.purchaseCost", amountForm).fill("1000000000");
    const purchase = await waitAnswer(() =>
      button("ux.ask", amountForm).click(),
    );
    assert.equal(purchase.result.metrics[0].value, 1000000000);
    assert.equal((await state()).revision, saved.revision + 1);

    const learn = page
      .getByRole("log")
      .getByRole("link", { name: T["copilot.readLesson"], exact: true })
      .first();
    assert.equal(await learn.getAttribute("href"), "/learn/goals");
    await learn.click();
    const education = JSON.parse(
      readFileSync(`shared/locales/${language}/education-v2.json`, "utf8"),
    );
    for (const { options } of education.goals.questions)
      await page.getByRole("radio", { name: options[0], exact: true }).check();
    await button("edu.check").click();
    await page.getByText(T["edu.complete"], { exact: false }).waitFor();
    assert.ok((await state()).completedLessons.includes("goals"));
    const otherLanguage = language === "en" ? "Bahasa Indonesia" : "English";
    await page.locator(".finance-language-trigger").first().click();
    await page
      .getByRole("menuitemradio", { name: otherLanguage, exact: true })
      .click();
    await page
      .locator(`html[lang="${language === "en" ? "id-ID" : "en-US"}"]`)
      .waitFor();
    await page.locator(".finance-language-trigger").first().click();
    await page
      .getByRole("menuitemradio", {
        name: language === "en" ? "English" : "Bahasa Indonesia",
        exact: true,
      })
      .click();
    await page.locator(`html[lang="${locale}"]`).waitFor();

    await button("demo.reset").click();
    await page.waitForURL("**/dashboard");
    const reset = await state();
    assert.notEqual(reset.accountId, initial.accountId);
    assert.equal(reset.revision, 0);
    await page.goto(new URL("/transactions", base).href);
    assert.equal(
      await page.getByText("V1 demo browser record", { exact: true }).count(),
      0,
    );
    await button("demo.exit").click();
    await page.waitForURL(base.href);
    assert.equal(
      (await context.request.get(new URL("/api/state", base).href)).status(),
      401,
    );
    if (process.env.QA_CHECK_PWA === "1") {
      const manifest = await context.request.get(
        new URL(
          language === "en"
            ? "/manifest-en.webmanifest"
            : "/manifest.webmanifest",
          base,
        ).href,
      );
      assert.equal(manifest.ok(), true);
      assert.equal((await manifest.json()).display, "standalone");
      await page.waitForFunction(() =>
        Boolean(navigator.serviceWorker.controller),
      );
      const cached = await page.evaluate(async () => {
        const names = await caches.keys();
        return (
          await Promise.all(
            names.map(async (name) =>
              (await (await caches.open(name)).keys()).map(
                (request) => new URL(request.url).pathname,
              ),
            ),
          )
        ).flat();
      });
      assert.ok(cached.includes("/"));
      assert.ok(cached.includes("/icon-192.png"));
      assert.ok(cached.every((path) => !path.startsWith("/api")));
    }
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.deepEqual(errors, []);
    console.log(`FinCheck demo ${locale} @ ${width}px passed`);
    await context.close();
  }
  console.log(JSON.stringify({ localBrowserMilliseconds: observations }));
} finally {
  await browser.close();
}
