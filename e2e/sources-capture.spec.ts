import { expect, test } from "@playwright/test";

const BUYER_POST =
  "We are a residential solar installer in Phoenix, Arizona. Our shared leads are too expensive and mostly bad leads. " +
  "We need solar leads and are looking for a Meta ads agency to run Facebook ads for solar. Can anyone recommend an agency?";

const SELLER_POST =
  "I run Facebook ads for solar companies and I am a freelancer. Hire me: we offer exclusive solar appointments, DM me for leads.";

test.describe("Source health (demo mode)", () => {
  test("shows connectors, pipeline numbers and the run log", async ({ page }) => {
    await page.goto("/sources");
    await expect(page.getByRole("heading", { name: "Source health" })).toBeVisible();
    await expect(page.getByTestId("sources-overview")).toBeVisible();
    await expect(page.getByTestId("ai-panel")).toContainText("this month");
    const enrichment = page.getByTestId("enrichment-panel");
    await expect(enrichment).toContainText("Contact enrichment");
    await expect(enrichment).toContainText("decision makers found");
    await expect(enrichment).toContainText("web search 3/10 today");

    const cards = page.getByTestId("source-card");
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThanOrEqual(4);
    await expect(page.locator('[data-testid="source-card"][data-kind="google_alerts"]')).toBeVisible();
    // A source that isn't set up says what's missing and can't be switched on.
    const reddit = page.locator('[data-testid="source-card"][data-kind="reddit"]');
    await expect(reddit.getByTestId("needs-setup")).toBeVisible();
    await expect(reddit.getByTestId("setup-problem")).toContainText("REDDIT_CLIENT_ID");
    await expect(reddit.getByRole("switch")).toBeDisabled();
    // Paid / not-built sources are shown but can't be switched on.
    await expect(page.locator('[data-testid="source-card"][data-kind="x"]')).toContainText("Not built yet");

    // The AI web search agent is listed first, with its monthly cost estimate.
    const ai = page.locator('[data-testid="source-card"][data-kind="ai_search"]');
    await expect(cards.first()).toHaveAttribute("data-kind", "ai_search");
    await expect(ai.getByTestId("ai-search-estimate")).toContainText("/month");
    await ai.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByTestId("ai-search-cost")).toContainText("a month");
    await page.getByLabel("Searches per run").selectOption("1");
    await expect(page.getByTestId("ai-search-cost")).toContainText("$5 a month");
    // Each ICP has a priority with its share of runs; the market split defaults to the playbook.
    const weights = page.getByTestId("ai-icp-weights");
    await expect(weights.getByRole("listitem")).toHaveCount(3);
    await expect(weights.getByRole("listitem").first()).toContainText("33%");
    await weights.getByRole("combobox").first().selectOption("0");
    await expect(weights.getByRole("listitem").first()).toContainText("0%");
    await expect(weights.getByRole("listitem").nth(1)).toContainText("50%");
    await expect(page.getByLabel("UAE & GCC share")).toHaveValue("50");
    await page.keyboard.press("Escape");

    // The AI job board search comes next, with its own cost estimate and extra job sites.
    const jobs = page.locator('[data-testid="source-card"][data-kind="ai_jobs"]');
    await expect(cards.nth(1)).toHaveAttribute("data-kind", "ai_jobs");
    await expect(jobs).toContainText("Indeed");
    await expect(jobs.getByTestId("ai-search-estimate")).toContainText("$5/month");
    await jobs.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByLabel("More job sites (optional)")).toBeVisible();
    await expect(page.getByLabel("Only posts from the last")).toHaveValue("14");
    await page.keyboard.press("Escape");

    // Feed settings open in a dialog.
    const rss = page.locator('[data-testid="source-card"][data-kind="rss"]');
    await rss.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByTestId("source-editor")).toBeVisible();
    await expect(page.getByTestId("feed-row").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("source-editor")).toBeHidden();

    // Each run row expands to its log.
    const runs = page.getByTestId("runs-table");
    await expect(runs).toBeVisible();
    await runs.locator("tbody tr").first().click();
    await expect(runs.locator("tbody tr[aria-expanded='true']")).toHaveCount(1);
  });
});

test.describe("Capture (demo mode)", () => {
  test("pre-fills from the bookmarklet and checks posts with the same rules as the pipeline", async ({ page }) => {
    const params = new URLSearchParams({ url: "https://example.com/forum/solar-help", title: "Need help with solar leads", text: BUYER_POST });
    await page.goto(`/capture?${params}`);
    await expect(page.getByRole("heading", { name: "Capture a post" })).toBeVisible();

    const form = page.getByTestId("capture-form");
    await expect(form.getByLabel("Link to the post")).toHaveValue("https://example.com/forum/solar-help");
    await expect(form.getByLabel("What the post says")).toHaveValue(BUYER_POST);

    // The bookmarklet link is a javascript: URL pointing back at this page.
    await expect(page.getByTestId("bookmarklet")).toHaveAttribute("href", /^javascript:.*\/capture\?url=/);

    await form.getByRole("button", { name: "Check post" }).click();
    const outcome = page.getByTestId("capture-outcome");
    await expect(outcome).toHaveAttribute("data-status", "accepted");
    await expect(outcome).toContainText("This would be a lead");
    await expect(outcome).toContainText("Solar");

    // A seller advertising their services is filtered out, with the reason shown.
    await form.getByLabel("What the post says").fill(SELLER_POST);
    await form.getByLabel("Title").fill("");
    await form.getByRole("button", { name: "Check post" }).click();
    await expect(outcome).toHaveAttribute("data-status", "rejected");
    await expect(outcome).toContainText("Why:");
  });

  test("validates the form", async ({ page }) => {
    await page.goto("/capture");
    const form = page.getByTestId("capture-form");
    await form.getByLabel("Link to the post").fill("https://example.com/p/1");
    await form.getByLabel("What the post says").fill("too short");
    await form.getByRole("button", { name: "Check post" }).click();
    await expect(form.getByRole("alert")).toContainText("Paste the post text");
  });
});

test("the bot page explains how to block the collector", async ({ page }) => {
  await page.goto("/bot");
  await expect(page.getByRole("heading", { name: "About our bot" })).toBeVisible();
  await expect(page.locator("pre").filter({ hasText: "Disallow: /" })).toContainText("User-agent: MadvertLabsLeadPortal");
});
