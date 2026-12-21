import { test, expect } from "@playwright/test";

test.describe("Terms of Service", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/terms-of-service/");
  });

  test("displays the page heading", async ({ page }) => {
    await expect(
      page.getByRole("heading", {
        name: "Terms of Service for Jazz Jam Studio",
      })
    ).toBeVisible();
  });

  test("includes a last updated date", async ({ page }) => {
    await expect(page.locator("body")).toContainText(
      "Last Updated: December 21, 2026"
    );
  });

  // Purchases on jazzjam.app go through Paddle (amypellegrini/jazzjamweb#174): Paddle is the
  // reseller and merchant of record, and its buyer terms apply to the purchase.
  test("says website purchases are sold by Paddle as merchant of record", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(
      page.getByRole("heading", { name: "Purchases on the Website" })
    ).toBeVisible();
    await expect(main).toContainText(
      "Our order process is conducted by our online reseller Paddle.com"
    );
    await expect(main).toContainText("merchant of record");
  });

  test("says Paddle's buyer terms apply to a website purchase", async ({
    page,
  }) => {
    await expect(
      page.locator("main").getByRole("link", { name: "Paddle's Buyer Terms" })
    ).toHaveAttribute("href", "https://www.paddle.com/legal/buyer-terms");
  });

  test("says payment is taken by Paddle and we never receive card details", async ({
    page,
  }) => {
    await expect(page.locator("main")).toContainText(
      "we never receive or store your card details"
    );
  });

  test("points website purchases to the course's buy page and the refund policy", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(
      main.getByRole("link", { name: "buy page" })
    ).toHaveAttribute("href", "/courses/block-chords/buy/");
    await expect(
      main.getByRole("link", { name: "Refund Policy" }).first()
    ).toHaveAttribute("href", "/refund-policy/");
    await expect(main).toContainText("within 14 days of the date of purchase");
  });

  test("grants a personal licence to the paid course content", async ({
    page,
  }) => {
    await expect(page.locator("main")).toContainText(
      "personal, non-transferable, non-exclusive licence to access that content"
    );
  });

  test("covers use of the website as well as the app", async ({ page }) => {
    await expect(page.locator("main")).toContainText(
      "creating an account or making a purchase on the Website"
    );
  });

  test("grants a personal, non-transferable licence to use the app", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText("Licence to Use the App");
    await expect(page.locator("body")).toContainText("personal");
    await expect(page.locator("body")).toContainText("non-transferable");
  });

  test("describes Pro Unlock as a one-time in-app purchase", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText("In-App Purchases");
    await expect(page.locator("body")).toContainText("Pro Unlock");
    await expect(page.locator("body")).toContainText("one-time");
  });

  test("references app store refund and restore-purchases policies", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText(
      "Refunds and Restoring Purchases"
    );
    await expect(page.locator("body")).toContainText("Google Play");
    await expect(page.locator("body")).toContainText("Restore Purchases");
  });

  test("includes limitation of liability and governing law clauses", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText("Limitation of Liability");
    await expect(page.locator("body")).toContainText("Governing Law");
    await expect(page.locator("body")).toContainText("laws of Spain");
  });

  test("provides a contact email", async ({ page }) => {
    await expect(page.locator("body")).toContainText("support@jazzjam.app");
  });

  test("has no horizontal scroll at a 375x812 mobile viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/terms-of-service/");
    const hasHorizontalScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalScroll).toBe(false);
  });
});
