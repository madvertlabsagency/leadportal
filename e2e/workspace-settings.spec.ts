import { expect, test } from "@playwright/test";

/** Settings tabs added in Phase 6: ICPs, Scoring, Outreach rules, AI & keys (demo mode). */

const noSideScroll = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test.describe("Settings tabs (demo mode)", () => {
  test("every tab opens without errors or sideways scrolling", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    for (const [tab, testId] of [
      ["icps", "icps-settings"],
      ["scoring", "scoring-settings"],
      ["outreach", "outreach-settings"],
      ["notifications", "notifications-settings"],
      ["ai", "ai-settings"],
    ]) {
      await page.goto(tab === "icps" ? "/settings" : `/settings?tab=${tab}`);
      await expect(page.getByTestId(testId)).toBeVisible();
      await noSideScroll(page);
    }
    expect(errors).toEqual([]);
  });

  test("ICPs: shows keywords, checks the form and adds a new ICP", async ({ page }) => {
    test.skip(test.info().project.name === "mobile", "ICPs are shared demo state: change them from one project only.");
    await page.goto("/settings");
    const cards = page.getByTestId("icp-card");
    const before = await cards.count();
    expect(before).toBeGreaterThan(0);
    await expect(cards.first()).toContainText("intent phrases");

    await page.getByTestId("add-icp").click();
    const form = page.getByTestId("icp-form");
    const name = `Dental clinics UK ${Date.now().toString(36)}`;
    await form.getByLabel("Name").fill(name);
    await form.getByLabel("Where").fill("United Kingdom");
    await form.getByLabel("Country codes").fill("United Kingdom");
    await form.getByLabel("Intent phrases").fill("need more patients\nrecommend a marketing agency");
    await form.getByLabel("Industry words").fill("dentist\ndental clinic");
    await form.getByRole("button", { name: "Add ICP" }).click();
    await expect(form.getByRole("alert")).toContainText("two-letter country codes");

    await form.getByLabel("Country codes").fill("GB");
    await form.getByRole("button", { name: "Add ICP" }).click();
    await expect(page.getByText(`${name} added.`)).toBeVisible();
    await expect(cards).toHaveCount(before + 1);
    const card = cards.filter({ hasText: name });
    await expect(card).toContainText("need more patients");

    // Pause it again so the demo stays tidy.
    await card.getByRole("switch", { name: `${name} is active` }).click();
    await expect(page.getByText(`${name} is paused.`)).toBeVisible();
  });

  test("Scoring: the preview reacts before saving, and bad values are caught", async ({ page }) => {
    await page.goto("/settings?tab=scoring");
    const preview = page.getByTestId("score-preview");
    await expect(preview.locator("li").first()).toContainText(/\dhot/i); // score, then its tier

    await page.getByLabel("Hot from").fill("99");
    await page.getByLabel("Warm from").fill("98");
    await expect(preview.locator("li").first()).not.toContainText(/\dhot/i);

    await page.getByLabel("Warm from").fill("99");
    await expect(page.getByText("The Warm threshold must be below Hot")).toBeVisible();
    await expect(page.getByTestId("save-scoring")).toBeDisabled();
  });

  test("Outreach rules: follow-up schedule preview and save", async ({ page }) => {
    await page.goto("/settings?tab=outreach");
    const days = page.getByLabel("Days after the first message");
    await days.fill("7, 3");
    const schedule = page.getByRole("list", { name: "Reminder schedule" });
    await expect(schedule).toContainText("Day 3: follow-up 1");
    await expect(schedule).toContainText("Day 7: follow-up 2");
    test.skip(test.info().project.name === "mobile", "Rules are shared demo state: save them from one project only.");
    await page.getByTestId("save-outreach-rules").click();
    await expect(page.getByText("Outreach rules saved.")).toBeVisible();
  });

  test("AI & keys: budget meter and key status, never key values", async ({ page }) => {
    await page.goto("/settings?tab=ai");
    await expect(page.getByTestId("ai-meter")).toBeVisible();
    await expect(page.getByRole("meter", { name: "AI spend this month" })).toBeVisible();
    const keys = page.getByTestId("key-list");
    await expect(keys.getByTestId("key-anthropic")).toBeVisible();
    await expect(keys).toContainText("ANTHROPIC_API_KEY");
    await expect(keys).not.toContainText("sk-ant-");
    await expect(page.getByLabel("Model for checking posts")).toBeVisible();
    await noSideScroll(page);
  });
});
