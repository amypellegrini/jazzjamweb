import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The pricing page (amypellegrini/jazzjamweb#174). It is the one page on the site that
// shows a price, and that price is the web course price from the generated shared data
// (`web.coursePrice`, set in the workbench's content/shared.json), never a literal typed
// into the template. The expectations below read the same file the build reads, so a new
// price from the workbench needs no edit here.
const shared = JSON.parse(
  readFileSync(join(__dirname, "..", "src", "_data", "shared.json"), "utf8")
);
const coursePrice: string = shared.web.coursePrice;
const templateSource = readFileSync(
  join(__dirname, "..", "src", "pricing.njk"),
  "utf8"
);

test.describe("Pricing", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/pricing/");
  });

  test("displays the page heading", async ({ page }) => {
    await expect(
      page.getByRole("heading", { level: 1, name: "Pricing" })
    ).toBeVisible();
  });

  test("names the Block Chords course as the product on sale", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { level: 2, name: "Piano Block Chords" })
    ).toBeVisible();
  });

  test("shows the course price from the shared data", async ({ page }) => {
    expect(coursePrice.trim()).not.toBe("");
    const price = page.locator("[data-course-price]");
    await expect(price).toBeVisible();
    await expect(price).toHaveText(coursePrice);
  });

  test("renders the price from shared data rather than a literal in the template", () => {
    expect(templateSource).toContain("{{ shared.web.coursePrice }}");
    expect(templateSource).not.toContain(coursePrice);
  });

  // A working purchase is amypellegrini/jazzjamweb#98. Until then the page's one call to
  // action is a plain link to the course, and nothing on it can start a checkout.
  test("its call to action links to the course and starts no purchase", async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (request) => requests.push(new URL(request.url()).pathname));

    const cta = page.locator("[data-pricing-cta]");
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute("href", "/courses/block-chords/");
    await expect(page.locator("main button, main form")).toHaveCount(0);

    await cta.click();
    await expect(page).toHaveURL(/\/courses\/block-chords\/$/);
    expect(requests).not.toContain("/billing/config");
    expect(requests).not.toContain("/assets/vendor/revenuecat/purchases.es.js");
    expect(requests).not.toContain("/assets/js/billing/purchases.mjs");
  });

  test("says checkout is not open yet and that Paddle will take payment", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(main).toContainText("Online checkout is not open yet");
    await expect(main).toContainText("Paddle");
    await expect(main).toContainText("merchant of record");
  });

  test("links to the terms, the refund policy and the privacy policy", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(
      main.getByRole("link", { name: "Terms of Service" })
    ).toHaveAttribute("href", "/terms-of-service/");
    await expect(
      main.getByRole("link", { name: "Refund Policy" })
    ).toHaveAttribute("href", "/refund-policy/");
    await expect(
      main.getByRole("link", { name: "Privacy Policy" })
    ).toHaveAttribute("href", "/privacy-policy/");
  });

  test("has no horizontal scroll at a 375x812 mobile viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/pricing/");
    const hasHorizontalScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalScroll).toBe(false);
  });
});

// The price belongs on the pricing page only: the landing page, the course, the article and
// the legal pages stay free of it.
test.describe("The course price stays on the pricing page", () => {
  for (const path of [
    "/",
    "/courses/block-chords/",
    "/courses/block-chords/building-block-chords/",
    "/articles/block-chords/",
    "/terms-of-service/",
    "/privacy-policy/",
    "/refund-policy/",
    "/license/",
  ]) {
    test(`${path} does not show the course price`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response!.status()).toBe(200);
      await expect(page.locator("body")).not.toContainText(coursePrice);
    });
  }
});
