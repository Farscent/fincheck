import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
assert.ok(
  process.env.PLAYWRIGHT_MODULE,
  "Set PLAYWRIGHT_MODULE to an installed Playwright index.mjs",
);
const { chromium } = await import(
  pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
);
assert.ok(
  process.env.QA_BASE_URL,
  "Set QA_BASE_URL to a disposable local server",
);
const target = new URL(process.env.QA_BASE_URL);
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(target.hostname));
const base = target.origin;
const output = process.env.QA_OUTPUT;
if (output) mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [loc, width] of [
    ["en", 1440],
    ["id", 390],
  ]) {
    const ctx = await browser.newContext({ viewport: { width, height: 940 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const locale = loc === "en" ? "en-US" : "id-ID";
    const T = JSON.parse(
      readFileSync("src/i18n/locales/" + loc + "/ui.json", "utf8"),
    );
    await page.addInitScript(
      (l) => localStorage.setItem("fincheck.locale", l),
      locale,
    );
    await page.goto(base + "/", { waitUntil: "networkidle" });
    assert.equal(await page.locator("html").getAttribute("lang"), locale);
    const req = async (path, data) => {
      const options = {
        headers: { Origin: base, "X-FinCheck-Locale": locale },
        ...(data ? { data } : {}),
      };
      const r = await (data
        ? ctx.request.post(base + "/api" + path, options)
        : ctx.request.get(base + "/api" + path, options));
      const out = await r.json();
      assert.ok(r.ok(), JSON.stringify(out));
      return out.data;
    };
    await req("/auth/register", {
      email: "browser-" + crypto.randomUUID() + "@example.invalid",
      name: "Assistant QA",
      password: "OnlyDisposable123!",
    });
    await req("/preferences", { locale });
    await req("/profile", {
      profile: {
        name: "Assistant QA",
        incomeType: "irregular",
        monthlyEssentials: 100000,
        emergencyMonths: 1,
        horizonDays: 30,
      },
      initialEmergency: 50000,
      revision: 0,
      commandId: crypto.randomUUID(),
    });
    const before = await req("/state");
    await page.goto(base + "/assistant", { waitUntil: "networkidle" });
    const question = page.getByLabel(T["copilot.question"], { exact: true });
    const log = page.getByRole("log");
    await page
      .getByRole("heading", { name: T["copilot.heading"], exact: true })
      .waitFor();
    const ask = async (text) => {
      await question.fill(text);
      const [res] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/api/copilot/answer") &&
            r.request().method() === "POST" &&
            r.ok(),
        ),
        page.getByRole("button", { name: T["ux.ask"], exact: true }).click(),
      ]);
      return (await res.json()).data;
    };
    const education = await ask(
      loc === "en"
        ? "How do I build a cushion when work dries up?"
        : "Gimana nyiapin uang pegangan saat sepi kerja?",
    );
    assert.equal(education.mode, "grounded");
    assert.equal(education.sources[0].id, "ojk9-liquidity-2019");
    const source = log
      .getByRole("link", { name: "Buku 9 – Perencanaan Keuangan", exact: true })
      .first();
    assert.match(await source.getAttribute("href"), /ojk\.go\.id/);
    const inflation = await ask(
      loc === "en" ? "What is inflation?" : "Apa itu inflasi?",
    );
    assert.equal(inflation.sources[0].id, "bi-inflation-definition");
    assert.equal(inflation.financeRevision, undefined);
    await log
      .getByRole("link", { name: "Inflasi", exact: true })
      .first()
      .waitFor();
    const currentRate = await ask(
      loc === "en"
        ? "What is the current inflation rate?"
        : "Berapa inflasi terbaru?",
    );
    assert.equal(currentRate.sources.length, 0);
    const denied = await ask(T["copilot.exampleTwo"]);
    assert.ok(denied.unknowns.includes("personalOff"));
    await page
      .getByRole("checkbox", { name: T["copilot.useRecords"], exact: true })
      .check();
    const sale = await ask(T["copilot.exampleTwo"]);
    assert.equal(sale.result.metrics[0].value, 2000000);
    await log
      .getByText(T["copilot.purchaseGapLabel"], { exact: true })
      .waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.doesNotMatch(await log.innerText(), /\{\w+\}/);
    if (output)
      await page.screenshot({
        path: join(output, "fincheck-grounded-" + loc + ".png"),
        fullPage: true,
      });
    await log
      .getByRole("link", { name: T["copilot.openPurchase"], exact: true })
      .click();
    const cost = page.getByLabel(T["copilot.purchaseCost"], { exact: true });
    await cost.pressSequentially("2000000");
    assert.equal(
      await cost.inputValue(),
      new Intl.NumberFormat(locale).format(2_000_000),
    );
    await page
      .getByRole("button", { name: T["simulation.update"], exact: true })
      .click();
    await page
      .locator(".verified-result")
      .getByText(T["copilot.purchaseGapLabel"], { exact: true })
      .waitFor();
    const after = await req("/state");
    assert.equal(after.revision, before.revision);
    assert.deepEqual(after.balances, before.balances);
    assert.deepEqual(errors, []);
    await page.goBack();
    await page
      .getByRole("heading", { name: T["copilot.heading"], exact: true })
      .waitFor();
    console.log(
      loc,
      width,
      "education citation, no-consent state, purchase, manual simulation and Back passed",
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}
