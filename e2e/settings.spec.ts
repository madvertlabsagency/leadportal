import { expect, test } from "@playwright/test";

test.describe("Settings → Notifications (demo mode)", () => {
  test("shows each channel with its setup steps, and demo never sends", async ({ page }) => {
    await page.goto("/");
    if (test.info().project.name === "mobile") await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("link", { name: "Settings" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByTestId("icps-settings")).toBeVisible(); // ICPs is the first tab
    await page.getByRole("navigation", { name: "Settings sections" }).getByRole("link", { name: "Notifications" }).click();
    await expect(page).toHaveURL(/\/settings\?tab=notifications/);
    await expect(page.getByTestId("notifications-settings")).toBeVisible();
    await expect(page.getByText("Demo mode never sends anything.")).toBeVisible();

    for (const [channel, envVar] of [
      ["email", "RESEND_API_KEY"],
      ["slack", "SLACK_WEBHOOK_URL"],
      ["telegram", "TELEGRAM_BOT_TOKEN"],
    ]) {
      const row = page.getByTestId(`channel-${channel}`);
      await expect(row).toHaveAttribute("data-state", "off");
      await expect(row).toContainText("Not set up");
      await expect(row).toContainText(envVar);
    }

    await page.getByTestId("channel-slack").getByRole("button", { name: "Send test" }).click();
    await expect(page.getByText(/Demo mode never sends messages/)).toBeVisible();

    await expect(page.getByText("Last digest:")).toContainText("never");
    await expect(page.getByText("Google Sheets mirror")).toBeVisible();

    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(scroll).toBeLessThanOrEqual(0);
  });

  test("an admin can save rules, and anyone can change their own emails", async ({ page }) => {
    test.skip(test.info().project.name === "mobile", "Rules are shared demo state: change them from one project only.");
    await page.goto("/settings?tab=notifications");
    const score = page.getByLabel("Alert score");
    await expect(score).toHaveValue("85");

    await score.fill("101");
    await page.getByTestId("save-rules").click();
    await expect(page.getByText("Use a score between 50 and 100")).toBeVisible();

    await score.fill("90");
    await page.getByLabel("Digest hour").selectOption("9");
    await page.getByTestId("save-rules").click();
    await expect(page.getByText("Notification rules saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Alert score")).toHaveValue("90");
    await expect(page.getByLabel("Digest hour")).toHaveValue("9");

    // Put the demo back the way it was.
    await page.getByLabel("Alert score").fill("85");
    await page.getByLabel("Digest hour").selectOption("8");
    await page.getByTestId("save-rules").click();
    await expect(page.getByText("Notification rules saved.").last()).toBeVisible();

    const digestEmail = page.getByRole("switch", { name: "Morning digest email" });
    await expect(digestEmail).toBeChecked();
    await digestEmail.click();
    await expect(digestEmail).not.toBeChecked();
    await page.waitForTimeout(800);
    await page.reload();
    await expect(page.getByRole("switch", { name: "Morning digest email" })).not.toBeChecked();
    await page.getByRole("switch", { name: "Morning digest email" }).click();
    await expect(page.getByRole("switch", { name: "Morning digest email" })).toBeChecked();
  });
});
