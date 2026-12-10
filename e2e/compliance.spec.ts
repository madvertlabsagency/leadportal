import { expect, test } from "@playwright/test";

/** Compliance center (Phase 6): Do-Not-Contact list, opt-out links, data requests and the rules. */

test.describe("Compliance (demo mode)", () => {
  test("is in the menu and shows the rules with their sources", async ({ page }) => {
    await page.goto("/");
    if (test.info().project.name === "mobile") await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("link", { name: "Compliance" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/compliance$/);
    await expect(page.getByTestId("compliance-center")).toBeVisible();
    for (const rule of ["CAN-SPAM", "UAE PDPL", "UAE telemarketing rules"]) await expect(page.getByRole("heading", { name: rule })).toBeVisible();
    await expect(page.getByText("isn't legal advice")).toBeVisible();
    await expect(page.getByRole("link", { name: /FTC compliance guide/ })).toHaveAttribute("href", /ftc\.gov/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("adds entries to the Do-Not-Contact list and skips what it can't read", async ({ page }) => {
    const tag = `${test.info().project.name}-${Date.now().toString(36)}`;
    await page.goto("/compliance");
    await page.getByLabel("Emails, websites or phone numbers").fill(`stop-${tag}@dnc-test.example\nnot a contact\ngmail.com`);
    await page.getByLabel("Reason (optional)").fill("Asked us to stop");
    await page.getByRole("button", { name: "Add to list" }).click();
    await expect(page.getByText("gmail.com is shared by millions of people. Add their full email address instead.")).toBeVisible();

    await page.getByLabel("Emails, websites or phone numbers").fill(`stop-${tag}@dnc-test.example\nnot a contact`);
    await page.getByRole("button", { name: "Add to list" }).click();
    await expect(page.getByText(/Added 1 entry · 1 skipped/)).toBeVisible();
    await page.getByLabel("Search the Do-Not-Contact list").fill(tag);
    await expect(page.getByTestId("dnc-entry")).toHaveCount(1);
    await expect(page.getByTestId("dnc-entry")).toContainText("Asked us to stop");
  });

  test("an opt-out link works once, only for its own address", async ({ page, browser }) => {
    const email = `owner-${test.info().project.name}-${Date.now().toString(36)}@optout-test.example`;
    await page.goto("/compliance");
    await page.getByLabel("Recipient email").fill(email);
    await page.getByRole("button", { name: "Make link" }).click();
    const line = await page.getByTestId("opt-out-result").locator("p").innerText();
    const url = /https?:\/\/\S+/.exec(line)![0];
    const path = new URL(url).pathname;

    // The recipient isn't signed in.
    const visitor = await browser.newContext();
    const optOut = await visitor.newPage();
    await optOut.goto(path);
    await expect(optOut.getByRole("heading", { name: "Stop our emails?" })).toBeVisible();
    await expect(optOut.getByText(email)).toHaveCount(0); // the address is partly hidden
    await optOut.getByTestId("confirm-opt-out").click();
    await expect(optOut.getByText("You won't hear from us again")).toBeVisible();

    // A changed link is refused.
    await optOut.goto(path.replace(/.$/, (c) => (c === "A" ? "B" : "A")));
    await expect(optOut.getByText("This link isn't valid")).toBeVisible();
    await visitor.close();

    await page.reload();
    await page.getByLabel("Search the Do-Not-Contact list").fill(email);
    await expect(page.getByTestId("dnc-entry")).toContainText("Opted out with the link in our email");
  });

  test("data requests: looks someone up and can block an address with nothing stored", async ({ page }) => {
    const email = `nobody-${test.info().project.name}-${Date.now().toString(36)}@lookup-test.example`;
    await page.goto("/compliance");
    await page.getByLabel("Search personal data").fill(email);
    await page.getByRole("button", { name: "Find" }).click();
    await expect(page.getByTestId("lookup-result")).toContainText("nothing stored");
    await page.getByTestId("lookup-result").getByRole("button", { name: "Block", exact: true }).click();
    await page.getByTestId("confirm-erase").click();
    await expect(page.getByText(new RegExp(`${email.replace(/[.]/g, "\\.")} is blocked`))).toBeVisible();
  });
});
