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
      "Last Updated: December 27, 2026"
    );
  });

  // Jazz Jam Studio is not a registered company, so the terms name the person behind it
  // (amypellegrini/jazzjamweb#194). Paddle can show that name to buyers.
  test("names the person who trades as Jazz Jam Studio", async ({ page }) => {
    const main = page.locator("main");
    await expect(main).toContainText(
      'operated by Vicente Saraco, trading as Jazz Jam Studio ("we", "us", or "our")'
    );
    await expect(main).toContainText(
      "Jazz Jam Studio is a trading name, not a registered company"
    );
  });

  // Spain's e-commerce law (LSSI, article 10) asks a site that sells for all of these.
  test("gives the owner's tax id, address and email", async ({ page }) => {
    const main = page.locator("main");
    for (const detail of [
      "Legal name: Vicente Saraco",
      "Trading name: Jazz Jam Studio",
      "Tax ID (NIF): Z0045710Z",
      "Address: Rambla del Poblenou 99, 1ro 1ra, 08005, Barcelona, Spain",
    ]) {
      await expect(main.getByRole("listitem").filter({ hasText: detail })).toBeVisible();
    }
    await expect(
      main.getByRole("listitem").getByRole("link", { name: "support@jazzjam.app" }).last()
    ).toHaveAttribute("href", "mailto:support@jazzjam.app");
  });

  test("says which names a buyer may see at checkout and on the receipt", async ({
    page,
  }) => {
    await expect(page.locator("main")).toContainText(
      "may show the name Vicente Saraco or Jazz Jam Studio"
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

  // The terms of the two web plans (amypellegrini/jazzjamweb#174, decided 22-12-2026): what
  // each plan covers, how the subscription renews and is cancelled, and what is refundable.
  // The plans' prices stay on the buy page; none of this names an amount.
  const websitePurchases = (page: import("@playwright/test").Page) =>
    page.locator("main li, main p");

  test("says the Lifetime plan covers the whole course, later parts included, and never expires", async ({
    page,
  }) => {
    const item = websitePurchases(page).filter({ hasText: "What the Lifetime plan covers." });
    await expect(item).toContainText(
      "the whole Piano Block Chords course and its drills, including parts of that course released after you buy"
    );
    await expect(item).toContainText("A Lifetime purchase does not expire");
    await expect(item).toContainText(
      "New courses are part of the monthly subscription, not the Lifetime plan"
    );
  });

  test("says the monthly subscription renews automatically until cancelled, charged by Paddle", async ({
    page,
  }) => {
    const item = websitePurchases(page).filter({ hasText: "Automatic renewal." });
    await expect(item).toContainText(
      "The monthly subscription renews automatically each month until you cancel it"
    );
    await expect(item).toContainText("Paddle charges the payment method you used at checkout");
  });

  test("explains how to cancel and that it takes effect at the end of the billing period", async ({
    page,
  }) => {
    const item = websitePurchases(page).filter({ hasText: /^Cancelling\./ });
    await expect(item).toContainText("You can cancel the monthly subscription at any time");
    await expect(item).toContainText("the receipt Paddle emailed you");
    await expect(item.getByRole("link", { name: "paddle.net" })).toHaveAttribute(
      "href",
      "https://paddle.net/"
    );
    await expect(
      item.getByRole("link", { name: "support@jazzjam.app" })
    ).toHaveAttribute("href", "mailto:support@jazzjam.app");
    await expect(item).toContainText(
      "Cancelling takes effect at the end of your current billing period"
    );
    await expect(item).toContainText("you are not charged again");
  });

  test("says access lasts to the end of the paid period after cancelling", async ({
    page,
  }) => {
    const item = websitePurchases(page).filter({ hasText: "Access after cancelling." });
    await expect(item).toContainText(
      "you keep the subscription's access until the end of the period you have already paid for"
    );
    await expect(item).toContainText("Then that access ends");
  });

  test("says subscribers are told before a higher price is charged", async ({
    page,
  }) => {
    const item = websitePurchases(page).filter({ hasText: "Price changes." });
    await expect(item).toContainText(
      "you will be told before the new price is charged"
    );
    await expect(item).toContainText("you can cancel before that renewal");
  });

  test("limits refunds to a Lifetime purchase and the first subscription payment", async ({
    page,
  }) => {
    const item = websitePurchases(page).filter({ hasText: "Refunds." }).first();
    await expect(item).toContainText(
      "within 14 days of the date of purchase of a Lifetime plan, or of your first payment for the monthly subscription"
    );
    await expect(item).toContainText(
      "Renewal payments are not refundable, except where the law requires it"
    );
    await expect(item).toContainText("Cancelling stops future charges");
  });

  test("names no price in the terms", async ({ page }) => {
    await expect(page.locator("main")).not.toContainText(/[$€£]\s?\d/);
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
