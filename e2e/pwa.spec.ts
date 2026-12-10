import { expect, test } from "@playwright/test";

test.describe("Installable app", () => {
  test("serves a web app manifest with icons", async ({ request }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.ok()).toBe(true);
    const manifest = await res.json();
    expect(manifest).toMatchObject({ short_name: "Madvert Leads", display: "standalone", start_url: "/" });
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
    for (const path of ["/icons/icon-512.png", "/icons/apple-touch-icon.png", "/sw.js", "/offline.html"]) {
      expect((await request.get(path)).ok(), path).toBe(true);
    }
  });

  test("phones get a bottom tab bar", async ({ page }) => {
    await page.goto("/tasks");
    // By role, not test id: while the page streams, React keeps a hidden copy of the bar in the DOM.
    const nav = page.getByRole("navigation", { name: "Quick navigation" });
    if (test.info().project.name === "mobile") {
      await expect(nav).toBeVisible();
      await nav.getByRole("link", { name: "Outreach" }).click();
      await expect(page).toHaveURL(/\/outreach$/);
      await expect(nav.getByRole("link", { name: "Outreach" })).toHaveAttribute("aria-current", "page");
    } else {
      await expect(nav).toBeHidden();
    }
  });
});
