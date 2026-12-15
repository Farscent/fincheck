import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const { chromium } = await import(
  pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
);
const base = process.env.QA_BASE_URL ?? "http://127.0.0.1:5311";
assert.ok(
  ["127.0.0.1", "localhost"].includes(new URL(base).hostname),
  "Use a local disposable QA server",
);
const output = process.env.QA_OUTPUT ?? "output/playwright";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.QA_BROWSER_CHANNEL,
});
try {
  for (const [language, width] of [
    ["en", 1440],
    ["id", 390],
  ]) {
    const strings = JSON.parse(
      await readFile(
        new URL(`../src/i18n/locales/${language}/ui.json`, import.meta.url),
        "utf8",
      ),
    );
    const T = (key, name) => strings[key]?.replace("{{name}}", name ?? "");
    const groupAmount = (value) =>
      new Intl.NumberFormat(language === "en" ? "en-US" : "id-ID").format(
        value,
      );
    const context = await browser.newContext({
      viewport: { width, height: 940 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.text().includes("[FinCheck i18n] Missing key"))
        errors.push(m.text());
    });
    const api = async (path, data) => {
      const response = await context.request.fetch(`${base}/api${path}`, {
        method: data ? "POST" : "GET",
        data,
      });
      const reply = await response.json();
      assert.ok(response.ok(), JSON.stringify(reply));
      return reply.data;
    };
    const state = () => api("/state");
    const button = (key, scope = page) =>
      scope.getByRole("button", { name: T(key), exact: true });
    const heading = (key) =>
      page.getByRole("heading", { name: T(key), exact: true });
    async function chooseLanguage(name, scope = page) {
      await scope.locator(".finance-language-trigger").first().click();
      await page.getByRole("menuitemradio", { name, exact: true }).click();
    }
    const dialog = page.getByRole("dialog");
    const formPage = page.locator(".ux-form-page");
    const link = (key, scope = page) =>
      scope.getByRole("link", { name: T(key), exact: true });
    const field = (key, scope = formPage) =>
      scope.getByLabel(T(key), { exact: true });
    const actions = (name) =>
      page.getByRole("button", {
        name: T("ux.itemActions", name),
        exact: true,
      });
    const menuItem = (key) =>
      page.getByRole("menuitem", { name: T(key), exact: true });
    async function nav(key) {
      const main = {
        "ui.home": "overview",
        "ui.transactions": "spending",
        "ui.financial_plan": "income",
        "ui.financial_goals": "goals",
      };
      if (width <= 800 && main[key])
        await link(
          `ux.nav.${main[key]}`,
          page.locator(".ux-mobile-nav"),
        ).click();
      else {
        if (width <= 800) {
          if (new URL(page.url()).pathname !== "/more")
            await link("ux.more", page.locator(".ux-mobile-nav")).click();
          await link(key, page.locator(".studio-directory")).click();
        } else await link(key, page.locator("aside.studio-rail")).click();
      }
      await heading(key).waitFor();
    }
    const unique = Date.now() + "-" + language;
    await page.goto(base);
    await chooseLanguage(language === "en" ? "English" : "Bahasa Indonesia");
    await heading("studio.landingTitle").waitFor();
    await page.screenshot({
      path: `${output}/fincheck-studio-landing-${language}-${width}.png`,
    });
    await page.goto(`${base}/transactions?month=2025-03`);
    await page.waitForURL(/\/login\?next=/);
    await heading("ui.sign_in").waitFor();
    await page.screenshot({
      path: `${output}/fincheck-studio-login-${language}-${width}.png`,
    });
    await link("ui.create_account").click();
    await page.waitForURL(/\/register\?next=/);
    await page.locator('input[name="name"]').fill("Browser QA");
    await page
      .locator('input[name="email"]')
      .fill(`fincheck-ux-${unique}@example.invalid`);
    await page.locator('input[name="password"]').fill("LongPassword123");
    await button("ui.create_account_begin").click();
    await page.waitForURL(/\/onboarding\?next=/);
    await heading("guide.welcome").waitFor();
    if (language === "en") {
      await button("guide.next", formPage).click();
      await field("v2.estimatedEssentials").fill("100000");
      await chooseLanguage("Bahasa Indonesia", formPage);
      await page.locator('html[lang="id-ID"]').waitFor();
      await chooseLanguage("English", formPage);
      assert.equal(
        await field("v2.estimatedEssentials").inputValue(),
        "100,000",
      );
      await button("guide.next", formPage).click();
      await button("guide.next", formPage).click();
      await formPage.getByText(T("guide.example"), { exact: true }).waitFor();
      await button("guide.next", formPage).click();
      await button("guide.finish", formPage).click();
    } else await button("guide.skipSetup", formPage).click();
    await page.waitForURL(`${base}/transactions?month=2025-03`);
    await page.reload();
    assert.equal(
      await page.locator('input[type="month"]').inputValue(),
      "2025-03",
    );
    await nav("ui.home");
    assert.equal((await state()).onboarded, true);
    await nav("ui.financial_plan");
    await button("ux.adjustAllocation").click();
    const emptyAllocation = formPage
      .locator(".ux-inline-field")
      .filter({ hasText: T("v2.emergency") })
      .getByRole("textbox");
    assert.equal(await emptyAllocation.inputValue(), "");
    await emptyAllocation.pressSequentially("40000");
    assert.equal(await emptyAllocation.inputValue(), groupAmount(40000));
    await emptyAllocation.fill("");
    assert.equal(await emptyAllocation.inputValue(), "");
    await page.goBack();
    await nav("ui.home");
    await button("ux.addTransaction").click();
    await page.waitForURL(/\/transactions\/new/);
    await button("ui.income", formPage).click();
    await field("v2.amount").pressSequentially("800000");
    assert.equal(await field("v2.amount").inputValue(), groupAmount(800000));
    if (language === "en") {
      await chooseLanguage("Bahasa Indonesia");
      assert.equal(
        await formPage
          .getByLabel("Nominal (rupiah)", { exact: true })
          .inputValue(),
        "800.000",
      );
      await chooseLanguage("English");
      assert.equal(await field("v2.amount").inputValue(), "800,000");
    }
    await field("v2.optionalDescription").fill("First receipt");
    await button("ux.previewAllocation", formPage).click();
    await button("ux.customize", formPage).click();
    const essentials = formPage
      .locator(".ux-inline-field")
      .filter({ hasText: T("v2.essentials") })
      .getByRole("textbox");
    const flexible = formPage
      .locator(".ux-inline-field")
      .filter({ hasText: T("v2.flexible") })
      .getByRole("textbox");
    const emergency = formPage
      .locator(".ux-inline-field")
      .filter({ hasText: T("v2.emergency") })
      .getByRole("textbox");
    await essentials.fill("200000");
    await emergency.fill("100000");
    await flexible.fill("200000");
    assert.equal(await flexible.inputValue(), groupAmount(200000));
    await button("ux.saveTransaction", formPage).click();
    await formPage.waitFor({ state: "hidden" });
    assert.equal((await state()).balances.unallocated, 300000);
    await button("ux.addTransaction").click();
    await field("v2.amount").fill("25.000");
    assert.equal(await field("v2.amount").inputValue(), groupAmount(25000));
    await field("v2.amount").press("Home");
    await field("v2.amount").press("ArrowRight");
    await field("v2.amount").press("9");
    assert.equal(await field("v2.amount").inputValue(), groupAmount(295000));
    await field("v2.amount").press("Backspace");
    assert.equal(await field("v2.amount").inputValue(), groupAmount(25000));
    await field("v2.optionalDescription").fill("Lunch at the market");
    await button("ux.saveTransaction", formPage).click();
    await formPage.waitFor({ state: "hidden" }); // No second confirmation for routine spending.
    assert.equal((await state()).balances.essentials, 175000);
    await nav("ui.transactions");
    await actions("Lunch at the market").click();
    await menuItem("ux.edit").click();
    await page.waitForURL(/\/transactions\/.+\/edit/);
    await page.reload();
    assert.equal(await field("v2.amount").inputValue(), groupAmount(25000));
    const original = await field("v2.date").inputValue();
    const start = new Date(original.slice(0, 7) + "-01T00:00:00Z");
    start.setUTCDate(0);
    const lastMonth = start.toISOString().slice(0, 10);
    await field("v2.amount").fill("30000");
    await field("v2.date").fill(lastMonth);
    await button("ui.save_changes", formPage).click();
    await formPage.waitFor({ state: "hidden" });
    await button("v2.previous").click();
    await actions("Lunch at the market").click();
    await page.keyboard.press("Escape");
    await page.screenshot({
      path: `${output}/fincheck-studio-transactions-${language}-${width}.png`,
    });
    await actions("Lunch at the market").click();
    await menuItem("ux.delete").click();
    await dialog
      .getByText(T("ux.deleteTransactionMessage"), { exact: true })
      .waitFor();
    await button("ux.delete", dialog).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByText(T("ux.noTransactions"), { exact: true }).waitFor();
    assert.equal((await state()).balances.essentials, 200000);
    await nav("ui.financial_plan");
    await button("ux.adjustAllocation").click();
    await formPage
      .locator(".ux-inline-field")
      .filter({ hasText: T("v2.emergency") })
      .getByRole("textbox")
      .fill("50000");
    await formPage
      .getByText(T("ux.emergencyWarning"), { exact: true })
      .waitFor();
    assert.equal(await button("ui.save_changes", formPage).isEnabled(), false);
    await formPage
      .getByRole("checkbox", { name: T("ux.acceptImpact") })
      .check();
    await button("ui.save_changes", formPage).click();
    await formPage.waitFor({ state: "hidden" });
    assert.equal((await state()).balances.unallocated, 350000);
    await nav("ui.financial_goals");
    await button("ux.addGoal").click();
    await field("v2.goalName").fill("Study fees");
    await field("v2.goalTarget").fill("400000");
    assert.equal(
      await field("v2.goalTarget").inputValue(),
      groupAmount(400000),
    );
    await button("ui.save_goal", formPage).click();
    await heading("ui.financial_goals").waitFor();
    await button("ux.addSavings").click();
    await field("v2.amount").fill("75000");
    await button("ux.addSavings", formPage).click();
    await formPage.waitFor({ state: "hidden" });
    await actions("Study fees").click();
    await menuItem("ux.edit").click();
    await field("v2.goalName").fill("Tuition savings");
    await button("ui.save_goal", formPage).click();
    await formPage.waitFor({ state: "hidden" });
    await actions("Tuition savings").click();
    await menuItem("ux.delete").click();
    assert.match(await dialog.innerText(), /75[,.]000/);
    await button("ux.deleteGoal", dialog).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await state()).balances.unallocated, 350000);
    await nav("ui.home");
    const beforeShortfall = await state();
    await button("ux.addTransaction").click();
    await formPage
      .getByRole("combobox", { name: T("v2.category"), exact: true })
      .selectOption("medical");
    await field("v2.amount").fill("900000");
    await field("v2.optionalDescription").fill("Unexpected expense");
    const approval = formPage.getByRole("checkbox");
    assert.equal(await approval.isChecked(), false);
    await button("ux.saveTransaction", formPage).click();
    assert.equal((await state()).revision, beforeShortfall.revision);
    await formPage
      .getByRole("combobox", { name: T("v2.funding"), exact: true })
      .selectOption("flexible");
    await button("ux.saveTransaction", formPage).click();
    await formPage
      .locator(".ux-impact .notice")
      .filter({ hasText: /350[,.]000/ })
      .waitFor();
    await button("ux.adjustAllocation", formPage).click();
    const allocationDialog = page.getByRole("dialog", {
      name: T("ux.adjustAllocation"),
    });
    await allocationDialog
      .getByText(T("ux.allocationExplain"), { exact: true })
      .waitFor();
    await button("ux.cancel", allocationDialog).click();
    assert.equal(await field("v2.amount").inputValue(), groupAmount(900000));
    await formPage
      .getByRole("checkbox", { name: T("ux.acceptImpact") })
      .check();
    await button("ux.saveTransaction", formPage).click();
    await formPage.waitFor({ state: "hidden" });
    const shortfall = await state();
    assert.equal(shortfall.uncovered, 350000);
    assert.equal(
      shortfall.balances.emergency,
      beforeShortfall.balances.emergency,
    );
    await nav("ui.transactions");
    await actions("Unexpected expense").click();
    await menuItem("ux.delete").click();
    await button("ux.delete", dialog).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal((await state()).uncovered, 0);
    await nav("ui.home");
    await button("guide.startTour").click();
    await page
      .getByText(T("guide.tour.balance.body"), { exact: true })
      .waitFor();
    if (language === "en") {
      for (let i = 0; i < 6; i++) await button("guide.next").click();
      await button("guide.finish").click();
    } else await button("guide.dismissTour").click();
    await button("guide.startTour").waitFor({ state: "hidden" });
    await page.reload();
    await heading("ui.home").waitFor();
    assert.equal(await button("guide.startTour").count(), 0);
    assert.equal((await state()).guideFinished, true);
    const localeGroup = page.locator(".studio-topbar"),
      unchanged = await state();
    await chooseLanguage(
      language === "en" ? "Bahasa Indonesia" : "English",
      localeGroup,
    );
    await page
      .locator(`html[lang="${language === "en" ? "id-ID" : "en-US"}"]`)
      .waitFor();
    await chooseLanguage(
      language === "en" ? "English" : "Bahasa Indonesia",
      localeGroup,
    );
    await heading("ui.home").waitFor();
    assert.equal((await state()).revision, unchanged.revision);
    await nav("guide.help");
    await button("guide.restartSetup").click();
    await heading("guide.welcome").waitFor();
    await button("guide.skipSetup", formPage).click();
    await formPage.waitFor({ state: "hidden" });
    assert.equal((await state()).balances.unallocated, 350000);
    await button("guide.restartTour").click();
    await page
      .getByText(T("guide.tour.balance.body"), { exact: true })
      .waitFor();
    await button("guide.dismissTour").click();
    await nav("ui.ai_assistant");
    await page
      .getByLabel(T("ui.your_question"))
      .fill(
        language === "en"
          ? "How do I change my financial plan?"
          : "Bagaimana cara menghapus target tabungan?",
      );
    await page.locator(".copilot-main input[type=checkbox]").check();
    await button("ux.ask").click();
    await page
      .getByText(
        T(language === "en" ? "guide.help.plan.body" : "guide.help.goals.body"),
        { exact: true },
      )
      .waitFor();
    if (process.env.QA_PROVIDER_FIXTURE === "1") {
      const before = await state();
      assert.equal(
        before.aiAvailable,
        true,
        "Start tests/browser-server.ts with the mock provider",
      );
      await page.locator(".natural-entry summary").click();
      await page.getByLabel(T("entry.text")).fill("Belanja makan 50rb");
      await page.locator(".natural-entry input[type=checkbox]").check();
      await button("entry.interpret").click();
      await button("entry.review").click();
      assert.equal(await field("v2.amount").inputValue(), groupAmount(50000));
      assert.equal(
        (await state()).revision,
        before.revision,
        "Drafts must never save a transaction",
      );
      await button("ux.saveTransaction", formPage).click();
      await formPage.waitFor({ state: "hidden" });
      assert.equal(
        (await state()).balances.essentials,
        before.balances.essentials - 50000,
      );
      await page.getByLabel(T("ui.your_question")).fill("simulate_income 2jt");
      await button("ux.ask").click();
      await page
        .getByText(T("simulation.disclaimer"), { exact: true })
        .waitFor();
      assert.equal(
        (await state()).revision,
        before.revision + 1,
        "The simulation is read-only",
      );
    }
    await nav("ui.learn");
    await page.locator(".lesson-nav a").first().click();
    await page.waitForURL(/\/learn\/\w+/);
    await page.reload();
    await page.locator(".lesson-nav a[aria-current=page]").waitFor();
    await nav("ux.upcomingBills");
    await link("v2.addBill").click();
    await page.waitForURL(/\/bills\/new/);
    await field("v2.billName").fill("Electricity QA");
    await field("v2.amount").fill("50000");
    await button("v2.addBill", formPage).click();
    await page.waitForURL(/\/bills\?month=/);
    await page
      .getByRole("heading", { name: "Electricity QA", exact: true })
      .waitFor();
    const archiveMonth = lastMonth.slice(0, 7);
    for (const [day, note] of [
      [5, "Market groceries"],
      [10, "Bus ticket"],
    ]) {
      await api("/movements", {
        envelope: "essentials",
        amount: 2500,
        note,
        category: day === 5 ? "food" : "transport",
        transactionDate: `${archiveMonth}-${String(day).padStart(2, "0")}`,
        commandId: crypto.randomUUID(),
      });
    }
    await page.goto(`${base}/transactions?month=${archiveMonth}`);
    await actions("Market groceries").focus();
    await page.keyboard.press("Enter");
    await menuItem("ux.edit").waitFor();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    assert.equal(
      await actions("Market groceries").evaluate(
        (el) => el === document.activeElement,
      ),
      true,
    );
    assert.equal(await page.locator(".ux-day").count(), 2);
    await page.screenshot({
      path: `${output}/fincheck-studio-transactions-${language}-${width}.png`,
    });
    await page.keyboard.press("Control+k");
    const finder = page.getByRole("dialog", { name: T("fin.findPage") });
    const search = finder.getByRole("searchbox");
    assert.equal(
      await search.evaluate((el) => el === document.activeElement),
      true,
    );
    await button("fin.planningGroup", finder).click();
    await finder
      .getByRole("link", { name: new RegExp(T("ui.financial_goals")) })
      .waitFor();
    await search.fill(T("studio.analytics"));
    await finder
      .getByRole("link", { name: new RegExp(T("studio.analytics")) })
      .click();
    await page.waitForURL(`${base}/analytics`);
    await heading("studio.monthlyFlow").waitFor();
    await button("fin.chartFlow").click();
    await page
      .locator(".finance-wave-plot svg path.finance-wave-stroke")
      .first()
      .waitFor();
    if (
      width <= 640 &&
      archiveMonth.slice(0, 4) === new Date().getFullYear().toString()
    ) {
      await page.getByLabel(T("studio.chartMonth")).selectOption(archiveMonth);
    }
    await page.screenshot({
      path: `${output}/fincheck-studio-analytics-${language}-${width}.png`,
    });
    await link("studio.viewMonth").click();
    await page.waitForURL(/\/transactions\?month=/);
    await page.goBack();
    await page.waitForURL(`${base}/analytics`);
    await page.reload();
    await page
      .locator(".finance-chart-style button[aria-pressed=true]")
      .getByText(T("fin.chartFlow"))
      .waitFor();
    await page.goForward();
    await page.waitForURL(/\/transactions\?month=/);
    await nav("ui.home");
    await page.screenshot({
      path: `${output}/fincheck-ux-${language}-${width}.png`,
    });
    for (const w of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width: w, height: 940 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `Home overflow at ${w}`,
      );
    }
    assert.doesNotMatch(
      await page.locator("main").innerText(),
      /\{\w+\}|(?:guide|ux|v2|studio)\.[A-Za-z]/,
    );
    assert.deepEqual(errors, []);
    if (width <= 800) {
      await page.setViewportSize({ width, height: 940 });
      await link("ux.more", page.locator(".ux-mobile-nav")).click();
      await button("ui.sign_out", page.locator(".studio-directory")).click();
    } else
      await button("ui.sign_out", page.locator("aside.studio-rail")).click();
    await page.waitForURL(`${base}/login`);
    await page.goto(`${base}/settings`);
    await page.waitForURL(/\/login\?next=/);
    await page
      .locator('input[name="email"]')
      .fill(`fincheck-ux-${unique}@example.invalid`);
    await page.locator('input[name="password"]').fill("LongPassword123");
    await button("ui.sign_in").click();
    await page.waitForURL(`${base}/settings`);
    await heading("ui.settings").waitFor();
    await context.close();
    console.log(`FinCheck UX ${language} @ ${width}px passed`);
  }
} finally {
  await browser.close();
}
