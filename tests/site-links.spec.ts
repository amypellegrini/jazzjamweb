import { test, expect } from "@playwright/test";

// A Paddle reviewer has to be able to find the prices, the terms, the privacy policy and the
// refund policy from the site itself (amypellegrini/jazzjamweb#174), so every page's footer
// links to all of these, and each link leads to a page that is really there. "Pricing" is the
// course's buy page: the prices live where buying starts.
const REQUIRED = [
  {
    name: "Pricing",
    href: "/courses/block-chords/buy/",
    heading: "Get the Piano Block Chords course",
  },
  {
    name: "Terms of Service",
    href: "/terms-of-service/",
    heading: "Terms of Service for Jazz Jam Studio",
  },
  {
    name: "Privacy Policy",
    href: "/privacy-policy/",
    heading: "Privacy Policy for Jazz Jam Studio",
  },
  {
    name: "Refund Policy",
    href: "/refund-policy/",
    heading: "Refund Policy for Jazz Jam Studio",
  },
  // A buyer with a problem looks here, not in the legal pages (amypellegrini/jazzjamweb#101).
  {
    name: "Help",
    href: "/help/",
    heading: "Help with your purchase",
  },
];

const PAGES = [
  "/",
  "/articles/block-chords/",
  "/courses/block-chords/",
  "/courses/block-chords/building-block-chords/",
  "/courses/block-chords/buy/",
  "/terms-of-service/",
  "/privacy-policy/",
  "/refund-policy/",
  "/license/",
  "/help/",
  "/account/",
  "/dashboard/",
];

test.describe("Footer links to the pricing and policy pages", () => {
  for (const path of PAGES) {
    test(`${path} links to pricing, terms, privacy, refunds and help`, async ({
      page,
    }) => {
      await page.goto(path);
      const footer = page.locator("footer");
      for (const { name, href } of REQUIRED) {
        const link = footer.getByRole("link", { name, exact: true });
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute("href", href);
      }
      await expect(
        footer.getByRole("link", { name: "License", exact: true })
      ).toHaveAttribute("href", "/license/");
    });
  }

  for (const { name, href, heading } of REQUIRED) {
    test(`the ${name} link on the landing page opens that page`, async ({
      page,
    }) => {
      await page.goto("/");
      await page
        .locator("footer")
        .getByRole("link", { name, exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await expect(
        page.getByRole("heading", { level: 1, name: heading })
      ).toBeVisible();
    });
  }

  test("the footer fits a 375px phone without horizontal scroll", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    // /license/ is left out: its long source URLs already overflow a phone, footer or not.
    for (const path of PAGES.filter((path) => path !== "/license/")) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
});
