import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { gatedLessons } from "../../scripts/login-gate.mjs";

// The site publishes only the teaser of a lesson that needs a login (amypellegrini/jazzjamweb#198)
// or the course bought (amypellegrini/jazzjamweb#96).
// For the specs about what lessons say and do, not about who may read them: opens such a lesson
// whole, as the build kept it for the Worker. The gates themselves are tests/login-gate.spec.ts and
// tests/paywall.spec.ts.
const root = path.join(__dirname, "../..");
const course = JSON.parse(
  readFileSync(path.join(root, "src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);

export async function openWholeLessons(page: Page) {
  const gated = new Set(gatedLessons(course.lessons).map(({ url }) => url));
  await page.route(
    ({ pathname }) => gated.has(pathname),
    (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: readFileSync(path.join(root, "_gated", new URL(route.request().url()).pathname, "index.html"), "utf8"),
      }),
  );
}
