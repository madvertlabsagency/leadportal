import { expect, test } from "@playwright/test";

test.describe("Lead exports (demo mode)", () => {
  test("the export endpoint returns CSV, Excel and PDF files", async ({ request }) => {
    const csv = await request.get("/api/export/leads?format=csv&tier=warm");
    expect(csv.ok()).toBe(true);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["content-disposition"]).toMatch(/attachment; filename="madvert-leads-\d{4}-\d{2}-\d{2}\.csv"/);
    expect((await csv.text()).replace(/^﻿/, "")).toMatch(/^Company,Contact name,Role,ICP,Score,Tier/);

    const xlsx = await request.get("/api/export/leads?format=xlsx");
    expect(xlsx.ok()).toBe(true);
    expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");

    const pdf = await request.get("/api/export/leads?format=pdf&sort=score");
    expect(pdf.ok()).toBe(true);
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

    expect((await request.get("/api/export/leads?format=doc")).status()).toBe(400);
  });

  test("Export menu downloads the view, and the selection bar exports selected leads", async ({ page }) => {
    await page.goto("/leads");
    await expect(page.locator('[data-testid="lead-row"]:visible').first()).toBeVisible();
    await page.waitForTimeout(1000);

    await page.getByTestId("export-menu").click();
    const pdf = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /PDF report/ }).click();
    expect((await pdf).suggestedFilename()).toMatch(/^madvert-leads-.*\.pdf$/);
    await expect(page.getByText(/Exported \d+ leads? as PDF/)).toBeVisible();

    await page.locator('[data-testid="lead-row"]:visible input[type=checkbox]').first().check();
    await page.getByTestId("export-selected").click();
    await expect(page.getByRole("menu")).toContainText("1 selected lead");
    const xlsx = page.waitForEvent("download");
    await page.getByRole("menuitem", { name: /Excel/ }).click();
    expect((await xlsx).suggestedFilename()).toMatch(/^madvert-selected-leads-.*\.xlsx$/);
  });
});
