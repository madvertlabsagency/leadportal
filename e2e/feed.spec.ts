import { expect, test, type Page } from "@playwright/test";

/** Waits until the feed is hydrated and subscribed (cards are server-rendered before that). */
async function openFeed(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("connection-pill")).toHaveAttribute("data-state", "live");
  await expect(page.getByTestId("lead-card").first()).toBeVisible();
}

test.describe("Live Feed (demo mode)", () => {
  test("renders scored intent leads with a contact icon row", async ({ page }) => {
    await openFeed(page);
    const cards = page.getByTestId("lead-card");
    expect(await cards.count()).toBeGreaterThanOrEqual(10);

    const first = cards.first();
    await expect(first.getByLabel(/^Lead score \d+, (Hot|Warm|Cold)$/)).toBeVisible();
    await expect(first.getByRole("toolbar", { name: "Contact channels" })).toBeVisible();
    // Nine channel slots, available or greyed out.
    await expect(first.locator('[aria-label^="LinkedIn"], [aria-label^="Email"], [aria-label^="Phone"], [aria-label^="WhatsApp"], [aria-label^="Website"], [aria-label^="X:"], [aria-label^="Instagram"], [aria-label^="Facebook"], [aria-label^="Original post"]')).toHaveCount(9);
    await expect(page.getByTestId("stat-total")).not.toHaveText("0");
  });

  test("copies every contact detail of a lead in one click", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "clipboard permissions are Chromium-only in Playwright");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openFeed(page);
    const card = page.getByTestId("lead-card").filter({ has: page.getByTestId("copy-contacts") }).first();
    const company = (await card.locator("h3").textContent())!.trim();
    await card.getByTestId("copy-contacts").click();
    await expect(page.getByText("Contact details copied")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(company);
    expect(copied).toMatch(/^(Email|Phone|WhatsApp|Website|LinkedIn)( \([a-z, ]+\))?: /m);
  });

  test("a newly discovered lead slides into the feed in real time", async ({ page }) => {
    await openFeed(page);
    const cards = page.getByTestId("lead-card");
    const before = await cards.count();
    const firstIdBefore = await cards.first().getAttribute("data-lead-id");

    await expect(cards).toHaveCount(before + 1, { timeout: 20_000 });
    await expect(cards.first()).not.toHaveAttribute("data-lead-id", firstIdBefore!);
    await expect(cards.first().getByText("New", { exact: true })).toBeVisible();
  });

  test("filters by score tier and searches", async ({ page }) => {
    await openFeed(page);

    await page.getByTestId("tier-warm").click();
    await expect(page.getByTestId("tier-warm")).toHaveAttribute("aria-pressed", "true");
    const labels = await page.getByTestId("lead-card").getByLabel(/^Lead score/).evaluateAll((els) =>
      els.map((e) => e.getAttribute("aria-label")),
    );
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label).toMatch(/Warm$/);

    await page.getByTestId("tier-all").click();
    const company = (await page.getByTestId("lead-card").first().locator("h3").textContent())!.trim();
    await page.getByPlaceholder("Search company, person, quote…").fill(company);
    // Search is debounced, so poll until only matching companies remain.
    await expect
      .poll(async () => new Set(await page.getByTestId("lead-card").locator("h3").allTextContents()))
      .toEqual(new Set([company]));
  });

  test("J/K keyboard navigation selects cards", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard shortcuts are a desktop feature");
    await openFeed(page);
    const cards = page.getByTestId("lead-card");
    const firstId = await cards.nth(0).getAttribute("data-lead-id");
    const secondId = await cards.nth(1).getAttribute("data-lead-id");
    await page.keyboard.press("j");
    await page.keyboard.press("j");
    await expect(page.locator(`[data-lead-id="${secondId}"]`)).toHaveAttribute("data-selected", "");
    await page.keyboard.press("k");
    // Selection follows the lead, even if a new one arrived in between.
    await expect(page.locator(`[data-lead-id="${firstId}"]`)).toHaveAttribute("data-selected", "");
    await expect(page.locator("[data-selected]")).toHaveCount(1);
  });

  test("login page explains demo mode", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByText("Demo mode is on.")).toBeVisible();
    await page.getByRole("link", { name: "Open the demo feed" }).click();
    await expect(page).toHaveURL("/");
  });
});
