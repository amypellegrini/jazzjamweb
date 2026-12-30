import { test, expect, type Page } from "@playwright/test";

// Help for someone who bought the course, or something in the app, and is stuck
// (amypellegrini/jazzjamweb#101). Served by the plain static server here, with nobody signed in:
// a buyer who can't sign in has to be able to read it.
const section = (page: Page, name: string) =>
  page.locator("main section").filter({ has: page.getByRole("heading", { level: 2, name, exact: true }) });

test.describe("Purchase help", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/help/");
  });

  test("opens signed out, under its own heading", async ({ page }) => {
    await expect(page).toHaveURL(/\/help\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Help with your purchase" })).toBeVisible();
  });

  test("tells a buyer who can't get in what to try, in order", async ({ page }) => {
    const steps = section(page, "You can't open the course you bought").getByRole("listitem");
    await expect(steps).toHaveCount(3);

    await expect(steps.nth(0)).toContainText("Sign in with the account you bought with");
    await expect(steps.nth(0).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/account/sign-in/");
    await expect(steps.nth(0).getByRole("link", { name: "reset it" })).toHaveAttribute(
      "href",
      "/account/forgot-password/",
    );

    await expect(steps.nth(1).getByRole("link", { name: "account page" })).toHaveAttribute("href", "/account/");

    await expect(steps.nth(2)).toContainText("receipt");
    await expect(steps.nth(2).getByRole("link", { name: "support@jazzjam.app" })).toHaveAttribute(
      "href",
      "mailto:support@jazzjam.app",
    );
  });

  test("gives the 14-day refund rule, both routes and the Refund Policy", async ({ page }) => {
    const refund = section(page, "Get a refund for the course");
    await expect(refund).toContainText("full refund within 14 days");
    await expect(refund).toContainText("Lifetime: within 14 days of the date of purchase");
    await expect(refund).toContainText("Monthly: within 14 days of your first payment");
    await expect(refund).toContainText("Renewal payments are not refundable, except where the law requires it");
    await expect(refund.getByRole("link", { name: "paddle.net" })).toHaveAttribute("href", "https://paddle.net/");
    await expect(refund.getByRole("link", { name: "support@jazzjam.app" })).toHaveAttribute(
      "href",
      "mailto:support@jazzjam.app",
    );
    await expect(refund.getByRole("link", { name: "Refund Policy" })).toHaveAttribute("href", "/refund-policy/");
  });

  test("says a refund does not cancel Monthly by itself", async ({ page }) => {
    await expect(section(page, "Get a refund for the course")).toContainText(
      "does not by itself stop the subscription from renewing",
    );
  });

  test("says how to cancel Monthly, and that access lasts to the end of the paid period", async ({ page }) => {
    const cancel = section(page, "Cancel Monthly");
    await expect(cancel).toContainText("receipt Paddle emailed you");
    await expect(cancel.getByRole("link", { name: "paddle.net" })).toHaveAttribute("href", "https://paddle.net/");
    await expect(cancel.getByRole("link", { name: "support@jazzjam.app" })).toBeVisible();
    await expect(cancel).toContainText("until the end of the period you have already paid for");
  });

  test("says app purchases are separate, and how to restore them", async ({ page }) => {
    const app = section(page, "Purchases in the app");
    await expect(app).toContainText("separate from the course");
    await expect(app).toContainText("Restore purchases");
    await expect(app).toContainText("same Google account");
    // Once for a restore that fails, once for a refund Google Play no longer handles.
    await expect(app.getByRole("link", { name: "support@jazzjam.app" })).toHaveCount(2);
    // The app is only on Google Play: Apple instructions would send people nowhere.
    await expect(app).not.toContainText(/Apple|iPhone|iOS/);
  });

  test("sends an app refund to Google Play within 48 hours, and to us after that", async ({ page }) => {
    const routes = section(page, "Purchases in the app").getByRole("listitem");

    const within = routes.filter({ hasText: /^\s*Within 48 hours of buying:/ });
    await expect(within).toHaveCount(1);
    await expect(within.getByRole("link")).toHaveCount(1);
    await expect(within.getByRole("link", { name: "Google Play" })).toHaveAttribute(
      "href",
      "https://support.google.com/googleplay/answer/15574897",
    );

    const after = routes.filter({ hasText: /^\s*After 48 hours:/ });
    await expect(after).toHaveCount(1);
    await expect(after.getByRole("link")).toHaveCount(1);
    await expect(after.getByRole("link", { name: "support@jazzjam.app" })).toHaveAttribute(
      "href",
      "mailto:support@jazzjam.app",
    );
    await expect(after).toContainText("we'll look into it");
  });

  test("points app buyers in the EEA and the UK to Google's separate refund rules", async ({ page }) => {
    const line = section(page, "Purchases in the app")
      .getByRole("paragraph")
      .filter({ hasText: "European Economic Area or the UK" });
    await expect(line).toContainText("Google has separate refund rules");
    await expect(line.getByRole("link", { name: "Google's refund page for the EEA and the UK" })).toHaveAttribute(
      "href",
      "https://support.google.com/googleplay/answer/15575720",
    );
  });

  test("names no price", async ({ page }) => {
    await expect(page.locator("main")).not.toContainText(/[$€£]\s?\d/);
  });

  test("fits a 375px phone without horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test("the account page links to the help page from its own text", async ({ page }) => {
  await page.goto("/account/");
  await page.locator("main").getByRole("link", { name: "Get help with your purchase" }).click();
  await expect(page).toHaveURL(/\/help\/$/);
});
