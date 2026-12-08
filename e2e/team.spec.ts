import { expect, test } from "@playwright/test";

test.describe("Team (demo mode)", () => {
  test("lists members and validates the add-teammate form", async ({ page }) => {
    await page.goto("/");
    // On phones the sidebar lives in the menu.
    if (test.info().project.name === "mobile") await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("link", { name: "Team" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/team$/);
    await expect(page.getByTestId("member-row")).toHaveCount(4);
    await expect(page.getByTestId("member-count")).toHaveText("3 active");
    await expect(page.getByTestId("invite-row")).toHaveCount(1);

    await page.getByTestId("add-member").click();
    const form = page.getByTestId("add-member-form");
    await expect(form).toBeVisible();
    // A readable temporary password is generated in the browser.
    await expect(form.getByLabel("Temporary password")).toHaveValue(/^[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}$/);

    await form.getByRole("button", { name: "Add to team" }).click();
    await expect(form.getByText("Enter their name")).toBeVisible();
    await expect(form.getByText("Enter a valid email")).toBeVisible();

    await form.getByLabel("Full name").fill("Sara Khan");
    await form.getByLabel("Work email").fill("sara.new@madvertlabs.example");
    await form.getByText("Manager", { exact: true }).click();
    await form.getByRole("button", { name: "Add to team" }).click();
    // Demo mode never writes anything: the server action says so.
    await expect(form.getByRole("alert")).toContainText("Demo mode");
  });

  test("account page shows profile and password forms", async ({ page }) => {
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Account", level: 1 })).toBeVisible();
    await expect(page.getByLabel("Email")).toHaveValue("demo@madvertlabs.example");
    await page.getByLabel("New password", { exact: true }).fill("abc");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByText("Use at least 8 characters")).toBeVisible();
  });
});
