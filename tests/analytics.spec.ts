import { test, expect } from "@playwright/test";

test.describe("Analytics tracking", () => {
  const pages = [
    { name: "home page", path: "/" },
    { name: "privacy policy", path: "/privacy-policy/" },
    { name: "terms of service", path: "/terms-of-service/" },
    { name: "refund policy", path: "/refund-policy/" },
    { name: "block chords buy page", path: "/courses/block-chords/buy/" },
    { name: "license", path: "/license/" },
    { name: "block chords article", path: "/articles/block-chords/" },
    { name: "block chords course", path: "/courses/block-chords/" },
  ];

  for (const { name, path } of pages) {
    test(`${name} includes Plausible analytics script`, async ({ page }) => {
      await page.goto(path);
      const script = page.locator(
        'script[src="https://plausible.io/js/pa-6gVA4g1_BezmrRwhMYs_B.js"]'
      );
      await expect(script).toHaveCount(1);
      await expect(script).toHaveAttribute("async", "");
    });
  }
});
