import { expect, test } from "@playwright/test";

test.describe("Analytics (demo mode)", () => {
  test("shows KPIs and charts, with a table view and period filters", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();

    for (const key of ["found", "contacted", "replyRate", "meetings", "won", "firstTouch"]) {
      await expect(page.getByTestId(`kpi-${key}`)).toBeVisible();
    }
    for (const id of ["chart-per-day", "chart-funnel", "chart-channels", "chart-scores", "chart-first-touch", "table-reps", "table-sources"]) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    // Recharts drew real bars.
    await expect(page.getByTestId("chart-per-day").locator(".recharts-bar-rectangle").first()).toBeVisible();

    // Every chart can be read as a table.
    const funnel = page.getByTestId("chart-funnel");
    await funnel.getByRole("button", { name: "Table" }).click();
    await expect(funnel.getByRole("table")).toBeVisible();
    await expect(funnel.getByRole("cell", { name: "Found" })).toBeVisible();

    // Split leads per day by ICP.
    const perDay = page.getByTestId("chart-per-day");
    await perDay.getByRole("button", { name: "By ICP" }).click();
    await expect(perDay.getByRole("button", { name: "By ICP" })).toHaveAttribute("aria-pressed", "true");

    // Switch the period.
    await page.getByRole("link", { name: "7 days" }).click();
    await expect(page).toHaveURL(/days=7/);
    await expect(page.getByTestId("chart-per-day")).toContainText("last 7 days");

    expect(errors).toEqual([]);
  });

  test("has no sideways scrolling", async ({ page }) => {
    await page.goto("/analytics");
    await expect(page.getByTestId("chart-funnel")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
