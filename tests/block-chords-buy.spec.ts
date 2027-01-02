import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import nunjucks from "nunjucks";

// The buy page of the Piano Block Chords course (amypellegrini/jazzjamweb#174): where buying
// the course starts. It is the one page on the site that shows a price, and every price on it
// comes from the plans in the generated shared data (`web.plans`, set in the workbench's
// content/shared.json), never from a literal typed into the template. The expectations below
// read the same file the build reads, so a new price or plan from the workbench needs no
// edit here.
const BUY = "/courses/block-chords/buy/";

type Plan = {
  id: string;
  name: string;
  price: string;
  period: string;
  includes: string;
};

const shared = JSON.parse(
  readFileSync(join(__dirname, "..", "src", "_data", "shared.json"), "utf8")
);
const plans: Plan[] = shared.web.plans;
const templateSource = readFileSync(
  join(__dirname, "..", "src", "courses", "block-chords", "buy.njk"),
  "utf8"
);

type Part = { number: number; title: string; comingSoon?: boolean };

// The course outline: the same `parts` list the syllabus, the landing page and the lesson
// pages read. The buy page's outline section lives in its own include so the checks below
// can also render it against outlines other than today's.
const courseData = JSON.parse(
  readFileSync(
    join(__dirname, "..", "src", "courses", "block-chords", "block-chords.11tydata.json"),
    "utf8"
  )
);
const courseParts: Part[] = courseData.parts;
const outlineInclude = "block-chords/buy-outline.njk";
const outlineSource = readFileSync(
  join(__dirname, "..", "src", "_includes", outlineInclude),
  "utf8"
);

// The settled five-part outline of amypellegrini/jazzjamweb#181 (Part 5 "Consolidating the
// 2 5 1", nothing still to come), copied from that branch's course data on 22-12-2026. It is
// only a second outline to render against, so the page is shown to need no edit when it lands.
const settledParts: Part[] = [
  { number: 1, title: "Harmonisation techniques" },
  { number: 2, title: "Harmonising a minor 7th chord" },
  { number: 3, title: "Harmonising a dominant 7th chord" },
  { number: 4, title: "Harmonising a 2 5 1 progression" },
  { number: 5, title: "Consolidating the 2 5 1" },
];

// The outline's own wording: an intro sentence and a short list of what the course holds,
// set beside `parts` in the course data (sign-off of 23-12-2026). The first item names the
// number of published lessons through a `{lessons}` placeholder, so the number is counted
// from the lessons at build time and never typed into the data or the templates.
type BuyOutline = { intro: string; highlights: string[] };
const buyOutline: BuyOutline = courseData.buyOutline;
const LESSON_COUNT = "{lessons}";

function expectedHighlights(lessonCount: number): string[] {
  return buyOutline.highlights.map((item) =>
    item.split(LESSON_COUNT).join(String(lessonCount))
  );
}

// The same outline with a part still to be written, to show the "Coming soon" badge and its
// note appear only then. No part of today's course data is marked that way.
const partsWithOneToCome: Part[] = [
  ...settledParts,
  { number: 6, title: "A part still being written", comingSoon: true },
];

// Renders the outline include the way Eleventy does (Nunjucks, autoescaped, from
// src/_includes) and returns its text with whitespace collapsed, as a reader sees it.
function renderOutline(parts: Part[], lessonCount: number) {
  const env = new nunjucks.Environment(
    new nunjucks.FileSystemLoader(join(__dirname, "..", "src", "_includes")),
    { autoescape: true }
  );
  const html = env.render(outlineInclude, {
    parts,
    buyOutline,
    lessons: Array.from({ length: lessonCount }),
  });
  const text = (pattern: RegExp) => {
    const match = html.match(pattern);
    return match ? match[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : null;
  };
  return {
    html,
    intro: text(/<p[^>]*data-buy-outline-intro[^>]*>([\s\S]*?)<\/p>/),
    note: text(/<p[^>]*data-buy-coming-soon-note[^>]*>([\s\S]*?)<\/p>/),
    heading: text(/<h2[^>]*id="buy-course-outline"[^>]*>([\s\S]*?)<\/h2>/),
    highlights: [
      ...(html.match(/<ul[^>]*data-buy-highlights[^>]*>([\s\S]*?)<\/ul>/)?.[1] ?? "").matchAll(
        /<li[^>]*>([\s\S]*?)<\/li>/g
      ),
    ].map((match) => match[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()),
    badges: (html.match(/class="buy-part-soon"/g) ?? []).length,
  };
}

test.describe("The course outline on the buy page comes from the course data", () => {
  test("the buy page renders its outline from the shared include", () => {
    expect(templateSource).toContain(`{% include "${outlineInclude}" %}`);
    expect(templateSource).not.toContain("for part in parts");
  });

  // Nothing about the outline is typed into the page: no part title, and none of the
  // wording that went stale when the outline changed (sign-off of 22-12-2026).
  test("no outline wording is typed into the templates", () => {
    for (const source of [templateSource, outlineSource]) {
      expect(source).not.toMatch(/jazz standard/i);
      for (const part of [...courseParts, ...settledParts]) {
        expect(source).not.toContain(part.title);
      }
      expect(source).not.toMatch(/\b(five|six|seven|\d+) parts\b/i);
      expect(source).not.toContain(buyOutline.intro);
      for (const item of buyOutline.highlights) {
        expect(source).not.toContain(item);
        expect(source).not.toContain(item.replace(LESSON_COUNT, "").trim());
      }
      expect(source).not.toMatch(/\d+ lessons/);
    }
  });

  test("the outline's wording sits beside the parts in the course data", () => {
    expect(buyOutline.intro).toBe(
      "Learn diminished, diatonic and chromatic block chord harmonisation techniques and apply them to a 2 5 1 progression."
    );
    expect(buyOutline.highlights).toEqual([
      "{lessons} lessons with interactive sheet music, exercises and drills",
      "Drills covering all exercises in all keys at different tempos",
      "Detailed examples and each technique applied to minor seventh, dominant, and major sixth chords",
    ]);
    // The lesson count is counted, never typed: no digit anywhere in the outline wording.
    for (const item of [buyOutline.intro, ...buyOutline.highlights]) {
      expect(item.replace(/2 5 1/g, "")).not.toMatch(/\d/);
    }
  });

  for (const [name, parts] of [
    ["today's course data", courseParts],
    ["the settled five-part outline of #181", settledParts],
    ["an outline with a part still to come", partsWithOneToCome],
  ] as const) {
    test(`reads right with ${name}`, () => {
      const rendered = renderOutline([...parts], 21);
      expect(rendered.heading).toBe("Course contents");
      expect(rendered.intro).toBe(buyOutline.intro);
      expect(rendered.highlights).toEqual(expectedHighlights(21));
      expect(rendered.highlights[0]).toBe(
        "21 lessons with interactive sheet music, exercises and drills"
      );
      expect(rendered.badges).toBe(parts.filter((part) => part.comingSoon).length);
      for (const part of parts) {
        expect(rendered.html).toContain(`Part ${part.number}`);
        expect(rendered.html).toContain(part.title);
      }
      expect(rendered.html).not.toContain("published today");
      if (parts.some((part) => part.comingSoon)) {
        expect(rendered.note).toBe("The parts marked “Coming soon” are still being written.");
      } else {
        expect(rendered.note).toBeNull();
        expect(rendered.html).not.toContain("Coming soon");
      }
    });
  }
});

test.describe("Buying the Block Chords course", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BUY);
  });

  test("displays the page heading", async ({ page }) => {
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Get the Piano Block Chords course",
      })
    ).toBeVisible();
  });

  test("says what the course does for the student and what is in it", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(main.locator("[data-buy-tagline]")).toHaveText(
      "Make a melody sound like a full horn section at the piano."
    );
    await expect(main).toContainText("notated examples you can play back");
    await expect(main).toContainText("drills in all twelve keys");
    const tracking = main.locator(".buy-features li").filter({ hasText: "Progress tracking" });
    await expect(tracking.locator("strong")).toHaveText("Progress tracking");
    await expect(tracking).toContainText(
      "Keep track of completed lessons and practised drills, saved in your account."
    );
    await expect(main).not.toContainText("Your practice, on record");
  });

  // The outline is the course's own: the parts in the course data, with the ones still to
  // be written marked as such, so the page promises nothing the course does not have. Every
  // expectation here is read off that data, so a change to the outline needs no edit here.
  test("lists the course's parts and marks the ones still to come", async ({
    page,
  }) => {
    const items = page.locator("[data-buy-parts] > li");
    await expect(items).toHaveCount(courseParts.length);
    for (const [i, part] of courseParts.entries()) {
      const item = items.nth(i);
      await expect(item.locator(".buy-part-number")).toHaveText(`Part ${part.number}`);
      await expect(item.locator(".buy-part-title")).toHaveText(part.title);
      await expect(item.locator(".buy-part-soon")).toHaveCount(part.comingSoon ? 1 : 0);
    }
  });

  test("introduces the outline with the course's own sentence", async ({ page }) => {
    await expect(
      page.getByRole("heading", { level: 2, name: "Course contents", exact: true })
    ).toBeVisible();
    await expect(page.locator("[data-buy-outline-intro]")).toHaveText(buyOutline.intro);
  });

  // The lesson count is the number of lessons published today, counted at build time.
  test("lists what the course holds, counting the published lessons", async ({ page }) => {
    const items = page.locator("[data-buy-highlights] > li");
    await expect(items).toHaveText(expectedHighlights(courseData.lessons.length));
    await expect(items.first()).toHaveText(
      `${courseData.lessons.length} lessons with interactive sheet music, exercises and drills`
    );
    await expect(page.locator("main")).not.toContainText("published today");
  });

  test("explains the Coming soon badge only when a part carries one", async ({ page }) => {
    await expect(page.locator("[data-buy-coming-soon-note]")).toHaveCount(
      courseParts.some((part) => part.comingSoon) ? 1 : 0
    );
  });

  test("shows every plan from the shared data, in order", async ({ page }) => {
    expect(plans.length).toBeGreaterThan(0);
    const cards = page.locator("[data-plan]");
    await expect(cards).toHaveCount(plans.length);
    for (const [i, plan] of plans.entries()) {
      for (const field of [plan.name, plan.price, plan.period, plan.includes]) {
        expect(field.trim()).not.toBe("");
      }
      const card = cards.nth(i);
      await expect(card).toHaveAttribute("data-plan", plan.id);
      await expect(
        card.getByRole("heading", { level: 3, name: plan.name, exact: true })
      ).toBeVisible();
      await expect(card.locator("[data-plan-price]")).toHaveText(plan.price);
      await expect(card.locator("[data-plan-period]")).toHaveText(plan.period);
      await expect(card.locator("[data-plan-includes]")).toHaveText(
        plan.includes
      );
    }
  });

  test("renders the plans from shared data rather than literals in the template", () => {
    expect(templateSource).toContain("for plan in shared.web.plans");
    for (const field of ["name", "price", "period", "includes"]) {
      expect(templateSource).toContain(`{{ plan.${field} }}`);
    }
    for (const plan of plans) {
      for (const literal of [plan.name, plan.price, plan.period, plan.includes]) {
        expect(templateSource).not.toContain(literal);
      }
    }
    // No amount of money typed into the template at all, whatever the plans say today.
    expect(templateSource).not.toMatch(/[$€£]\s?\d/);
  });

  // The checkout is open (amypellegrini/jazzjamweb#98): each plan has a live button that
  // buys it. What pressing one does is tests/block-chords-buy-checkout.spec.ts, which runs
  // against the Worker; this is the wording, which needs no Worker.
  test("each plan's call to action reads as a live purchase, not COMING SOON", async ({
    page,
  }) => {
    for (const plan of plans) {
      const card = page.locator(`[data-plan="${plan.id}"]`);
      const cta = card.getByRole("button", { name: `${plan.name}: Buy now`, exact: true });
      await expect(cta).toBeVisible();
      await expect(cta).toBeEnabled();
      await expect(cta).toHaveCSS("text-transform", "uppercase");
      await expect(cta).toHaveAttribute("type", "button");
      await expect(cta).not.toHaveAttribute("aria-disabled", "true");
      await expect(cta).toHaveAccessibleDescription(/Payment is taken by Paddle/);
      await expect(card).not.toContainText(/coming soon/i);
    }
    await expect(page.locator("#plans")).not.toContainText(/coming soon/i);
  });

  test("says Paddle takes payment, and nowhere that the checkout is not open", async ({
    page,
  }) => {
    const main = page.locator("main");
    const note = page.locator("#buy-checkout-note");
    await expect(note).toContainText("Payment is taken by Paddle");
    await expect(note).toContainText("merchant of record");
    await expect(note).toContainText("shown at checkout before you pay");
    await expect(note).toContainText("ask you to sign in");
    await expect(main).not.toContainText(/not open yet/i);
    await expect(main).not.toContainText(/cannot buy/i);
    await expect(main).not.toContainText(/when it opens/i);
  });

  // The buttons need JavaScript, and say so without it.
  test("tells a visitor without JavaScript that buying needs it", () => {
    expect(templateSource).toMatch(/<noscript>[\s\S]*JavaScript[\s\S]*<\/noscript>/);
  });

  // The course is open to start for free; buying is not the only way in.
  test("keeps the way into the free course", async ({ page }) => {
    const free = page
      .locator("main")
      .getByRole("link", { name: "Start the course for free" });
    await expect(free.first()).toBeVisible();
    await expect(free.first()).toHaveAttribute("href", "/courses/block-chords/");
    await free.first().click();
    await expect(page).toHaveURL(/\/courses\/block-chords\/$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Piano Block Chords" })
    ).toBeVisible();
  });

  // The plans' own words come from shared data. What the page adds under "Good to know" is
  // the terms that hold for any one-off purchase or subscription (decided 22-12-2026), so it
  // names no plan and no price.
  test("says which payments the 14-day refund covers", async ({ page }) => {
    const refunds = page.locator(".buy-details li").filter({ hasText: "Refunds." });
    await expect(refunds).toContainText(
      "within 14 days of a one-off purchase, or of the first payment of a subscription"
    );
    await expect(refunds).toContainText("Renewal payments are not refunded");
  });

  test("says a subscription renews until cancelled and how long access lasts", async ({
    page,
  }) => {
    const item = page.locator(".buy-details li").filter({ hasText: "Subscriptions." });
    await expect(item).toContainText("renews automatically each month until you cancel");
    await expect(item).toContainText(
      "you keep access until the end of the period you have paid for"
    );
    await expect(item.getByRole("link", { name: "Terms of Service" })).toHaveAttribute(
      "href",
      "/terms-of-service/"
    );
  });

  test("links to the terms, the refund policy and the privacy policy", async ({
    page,
  }) => {
    const main = page.locator("main");
    await expect(
      main.getByRole("link", { name: "Terms of Service" }).last()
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
    await page.goto(BUY);
    const hasHorizontalScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalScroll).toBe(false);
  });
});

// The buy page replaced an earlier /pricing/ page that never reached jazzjam.app, so there
// is nothing to redirect: the old address is simply gone.
test("the old /pricing/ address is gone", async ({ request }) => {
  const response = await request.get("/pricing/");
  expect(response.status()).toBe(404);
});

// Prices belong on the buy page only: the landing page, the course, the article and the
// legal pages stay free of them.
test.describe("Plan prices stay on the buy page", () => {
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
    test(`${path} does not show a plan price`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response!.status()).toBe(200);
      for (const plan of plans) {
        await expect(page.locator("body")).not.toContainText(plan.price);
      }
    });
  }
});
