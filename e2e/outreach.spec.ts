import { expect, test, type Page } from "@playwright/test";

/** Server actions only work once React has hydrated the page. */
async function ready(page: Page, testId: string) {
  await expect(page.getByTestId(testId).first()).toBeVisible({ timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1200);
}

test.describe("Outreach tracking (demo mode)", () => {
  test("logs LinkedIn outreach done outside the portal, then the follow-up and their reply", async ({ page }) => {
    const tag = `${test.info().project.name}-${Date.now().toString(36)}`;
    const person = `Omar Test ${tag}`;
    const company = `E2E Dental ${tag}`;

    await page.goto("/outreach");
    await ready(page, "outside-outreach-form");
    const form = page.getByTestId("outside-outreach-form");
    await form.getByLabel("Their name").fill(person);
    await form.getByLabel("Role").fill("Founder");
    await form.getByLabel("LinkedIn profile link").fill(`linkedin.com/in/omar-${tag}`);
    await form.getByLabel("Company").fill(company);
    await form.getByLabel("City").fill("Dubai");
    await form.getByLabel("Your message (paste it)").fill("Hi Omar, saw the clinic is opening a second branch. We fill new chairs with Meta ads that book consults. Open to connect?");
    await form.getByRole("button", { name: "Save outreach" }).click();
    await expect(page.getByText(`${person} (${company}) added and outreach logged`).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Follow-up reminder: /).first()).toBeVisible();

    await form.getByRole("link", { name: "Open the lead" }).click();
    await expect(page).toHaveURL(/\/leads\/demo-lead-/);
    await ready(page, "lead-detail");
    await expect(page.getByRole("heading", { name: company, level: 1 })).toBeVisible();
    await expect(page.getByTestId("follow-up-due")).toContainText("Follow-up in 3 days");
    await expect(page.getByTestId("outreach-timeline")).toContainText("LinkedIn");

    // Follow-up 1 on WhatsApp.
    await page.getByRole("button", { name: "Log follow-up 1" }).click();
    const log = page.getByRole("dialog");
    await log.getByRole("radio", { name: "WhatsApp" }).click();
    await expect(log.getByTestId("reminder-preview")).toBeVisible();
    await log.getByRole("button", { name: /^Log / }).click();
    await expect(page.getByText(/Follow-up 1 on WhatsApp logged/).first()).toBeVisible({ timeout: 15_000 });

    // They replied: interested.
    await page.getByRole("button", { name: "Got a reply?" }).click();
    const reply = page.getByRole("dialog");
    await reply.getByRole("radio", { name: /Interested/ }).click();
    await expect(reply).toContainText("Replied");
    await reply.getByLabel("What did they say? (optional)").fill("Asked for pricing");
    await reply.getByRole("button", { name: /^Save/ }).click();
    await expect(page.getByText(/Saved as “Interested”/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("outreach-timeline")).toContainText("Asked for pricing");
  });

  test("writes AI drafts on the lead page and scores one", async ({ page }) => {
    await page.goto("/leads/demo-7-1");
    await ready(page, "lead-detail");
    await page.getByRole("button", { name: /Write drafts|Regenerate/ }).click();
    await expect(page.getByTestId("draft").first()).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Score it" }).first().click();
    await expect(page.getByTestId("review-card").first()).toBeVisible({ timeout: 20_000 });
  });

  test("scores a pasted message on the Templates page", async ({ page }) => {
    await page.goto("/templates");
    await ready(page, "templates-list");
    await expect(page.getByTestId("template-card").first()).toBeVisible();
    await page.getByLabel("Message to check").fill("Dear Sir, we are the best agency in the world. Buy now!!!");
    await page.getByRole("button", { name: "Score this message" }).click();
    await expect(page.getByTestId("review-card")).toBeVisible({ timeout: 20_000 });
  });

  test("leads table, pipeline and tasks load with sample data", async ({ page }) => {
    await page.goto("/leads?tier=hot");
    await ready(page, "leads-table");
    await expect(page.locator('[data-testid="lead-row"]:visible').first()).toBeVisible();

    await page.goto("/pipeline");
    await ready(page, "pipeline-board");
    await expect(page.locator("section[data-status]")).toHaveCount(10);
    await expect(page.getByTestId("pipeline-card").first()).toBeVisible();

    await page.goto("/tasks");
    await ready(page, "daily-counters");
    await expect(page.getByRole("button", { name: "New task" })).toBeVisible();
    await expect(page.locator('[data-testid^="tasks-"]').first()).toBeVisible();
  });
});
