import { test, expect } from "@playwright/test";

// The refund policy for purchases on jazzjam.app (amypellegrini/jazzjamweb#174): a full
// refund on request within 14 days of purchase, handled by Paddle, the merchant of record.
test.describe("Refund Policy", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/refund-policy/");
  });

  test("displays the page heading", async ({ page }) => {
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Refund Policy for Jazz Jam Studio",
      })
    ).toBeVisible();
  });

  test("includes a last updated date", async ({ page }) => {
    await expect(page.locator("body")).toContainText(
      "Last Updated: December 21, 2026"
    );
  });

  test("promises a full refund on request within 14 days of purchase", async ({
    page,
  }) => {
    await expect(page.locator("main")).toContainText(
      "you can ask for a full refund within 14 days of the date of purchase"
    );
  });

  test("says Paddle, the merchant of record, processes refunds", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(main).toContainText("merchant of record");
    await expect(main).toContainText("Paddle processes the refund");
  });

  test("explains how to ask for a refund, through Paddle or through us", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(
      page.getByRole("heading", { name: "How to Ask for a Refund" })
    ).toBeVisible();
    await expect(
      main.getByRole("link", { name: "paddle.net" })
    ).toHaveAttribute("href", "https://paddle.net/");
    await expect(
      main.getByRole("link", { name: "support@jazzjam.app" }).first()
    ).toHaveAttribute("href", "mailto:support@jazzjam.app");
  });

  test("says the refund goes back to the original payment method", async ({
    page,
  }) => {
    await expect(page.locator("main")).toContainText(
      "the payment method you used to buy"
    );
  });

  test("leaves statutory consumer rights untouched", async ({ page }) => {
    await expect(page.locator("main")).toContainText(
      "does not limit any rights you have as a consumer"
    );
  });

  test("sends app store purchases to the app store's own refund process", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(main).toContainText("Google Play");
    await expect(
      main.getByRole("link", { name: "Terms of Service" })
    ).toHaveAttribute("href", "/terms-of-service/");
  });

  test("has no horizontal scroll at a 375x812 mobile viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/refund-policy/");
    const hasHorizontalScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalScroll).toBe(false);
  });
});
