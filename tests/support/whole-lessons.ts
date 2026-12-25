import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

// The site publishes only the teaser of a lesson that needs a login (amypellegrini/jazzjamweb#198).
// For the specs about what lessons say and do, not about who may read them: opens such a lesson
// whole, as the build kept it for the Worker. The gate itself is tests/login-gate.spec.ts.
const root = path.join(__dirname, "../..");
const course = JSON.parse(
  readFileSync(path.join(root, "src/courses/block-chords/block-chords.11tydata.json"), "utf8"),
);

export async function openWholeLessons(page: Page) {
  for (const { url, access } of course.lessons)
    if (access === "login")
      await page.route(`**${url}`, (route) =>
        route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: readFileSync(path.join(root, "_gated", url, "index.html"), "utf8"),
        }),
      );
}
