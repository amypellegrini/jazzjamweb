import { test, expect } from "@playwright/test";

test.describe("Privacy Policy", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/privacy-policy/");
  });

  test("displays the page heading", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Privacy Policy for Jazz Jam Studio" })
    ).toBeVisible();
  });

  test("names the person responsible for personal data", async ({ page }) => {
    await expect(page.locator("main")).toContainText(
      "Jazz Jam Studio is the trading name of Vicente Saraco"
    );
    await expect(page.locator("main")).toContainText("data controller");
    // Paddle answers for the payment data it collects itself, as the purchases section says.
    await expect(page.locator("main")).toContainText(
      "except where it says another company is responsible, such as Paddle at checkout"
    );
  });

  test("discloses Sentry crash reporting in data collection", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText(
      "Crash Reporting via Sentry"
    );
    await expect(page.locator("body")).toContainText("crash reports");
    await expect(page.locator("body")).toContainText("device information");
    await expect(page.locator("body")).toContainText("stack traces");
  });

  test("states no PII is intentionally collected via Sentry", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText(
      "No personally identifiable information is intentionally collected"
    );
  });

  test("lists Sentry in third-party services with privacy policy link", async ({
    page,
  }) => {
    const sentryLink = page.getByRole("link", {
      name: /sentry.*privacy policy/i,
    });
    await expect(sentryLink).toBeVisible();
    await expect(sentryLink).toHaveAttribute(
      "href",
      "https://sentry.io/privacy/"
    );
  });

  test("lists all third-party services", async ({ page }) => {
    for (const service of [
      "MailerLite",
      "Google Play Store",
      "Sentry",
      "Plausible",
      "RevenueCat",
    ]) {
      await expect(page.locator("body")).toContainText(service);
    }
  });

  test("says RevenueCat is asked about the account at each sign-in, not only when buying", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText(
      "Each time you sign in, we also ask RevenueCat what your account has bought"
    );
    await expect(page.locator("body")).toContainText(
      "We ask again each time you open your account page while signed in"
    );
  });

  test("discloses RevenueCat in-app purchase data collection", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText(
      "In-App Purchases via RevenueCat"
    );
    await expect(page.locator("body")).toContainText("purchase receipts");
    await expect(page.locator("body")).toContainText("anonymous app user ID");
  });

  test("lists RevenueCat in third-party services with privacy policy link", async ({
    page,
  }) => {
    const revenueCatLink = page.getByRole("link", {
      name: /revenuecat.*privacy policy/i,
    });
    await expect(revenueCatLink).toBeVisible();
    await expect(revenueCatLink).toHaveAttribute(
      "href",
      "https://www.revenuecat.com/privacy/"
    );
  });

  test("covers GDPR rights for EU users with a contact route", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText(
      "Your Rights Under the GDPR"
    );
    for (const right of [
      "Right of access",
      "Right to rectification",
      "Right to erasure",
    ]) {
      await expect(page.locator("body")).toContainText(right);
    }
    await expect(page.locator("body")).toContainText("support@jazzjam.app");
  });

  test("discloses Plausible analytics on the website", async ({ page }) => {
    await expect(page.locator("body")).toContainText("Plausible Analytics");
    await expect(page.locator("body")).toContainText("does not use cookies");
    await expect(page.locator("body")).toContainText(
      "no personally identifiable information is collected"
    );
  });

  test("lists Plausible in third-party services with privacy policy link", async ({
    page,
  }) => {
    const plausibleLink = page.getByRole("link", {
      name: /plausible.*privacy policy/i,
    });
    await expect(plausibleLink).toBeVisible();
    await expect(plausibleLink).toHaveAttribute(
      "href",
      "https://plausible.io/privacy"
    );
  });

  test("explains Sentry data is used for bug fixing", async ({ page }) => {
    await expect(page.locator("body")).toContainText(
      "identify and fix bugs and improve app stability"
    );
  });

  test("shows when the policy was last updated", async ({ page }) => {
    await expect(page.locator("body")).toContainText(
      "Last Updated: December 30, 2026"
    );
  });

  test("has a section on accounts and Google sign-in", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Accounts and Google Sign-In" })
    ).toBeVisible();
    await expect(page.locator("body")).toContainText("Continue with Google");
  });

  test("discloses what email sign-up collects", async ({ page }) => {
    await expect(page.locator("body")).toContainText(
      "we collect your email address and a password"
    );
    await expect(page.locator("body")).toContainText("hashed");
  });

  // Passwords pass through the jazzjam.app Worker on their way to the
  // authentication provider, so "never see" would be false; "never store" is
  // the claim we can stand behind.
  test("claims only that passwords are never stored in plain text", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(body).toContainText("we never store it in plain text");
    await expect(body).not.toContainText(/never see it in plain text/i);
  });

  test("discloses the Google scopes requested and the data received", async ({
    page,
  }) => {
    const body = page.locator("body");
    for (const scope of ["openid", "email", "profile"]) {
      await expect(
        page.locator("code").filter({ hasText: new RegExp(`^${scope}$`) })
      ).toBeVisible();
    }
    await expect(body).toContainText(
      "your Google account's email address, your name, your profile picture, and a Google account identifier"
    );
    await expect(body).toContainText(
      "We do not get access to your Gmail, contacts, Google Drive, or anything else in your Google account"
    );
  });

  test("discloses that account data is stored with Supabase", async ({
    page,
  }) => {
    await expect(page.locator("body")).toContainText("Supabase Auth");
    const supabaseLink = page.getByRole("link", {
      name: /supabase.*privacy policy/i,
    });
    await expect(supabaseLink).toBeVisible();
    await expect(supabaseLink).toHaveAttribute(
      "href",
      "https://supabase.com/privacy"
    );
  });

  test("discloses the sign-in session cookies", async ({ page }) => {
    const body = page.locator("body");
    await expect(body).toContainText("session cookies");
    await expect(body).toContainText("HttpOnly");
    await expect(body).toContainText(
      "up to 30 days from your most recent visit"
    );
    await expect(body).toContainText("renew each time you return");
    await expect(body).toContainText(
      "None of these cookies are used for tracking or advertising"
    );
  });

  test("discloses the cookie that names the student to the course pages", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(body).toContainText(
      "a cookie that holds a scrambled identifier for your account"
    );
    await expect(body).toContainText(
      "so that the lessons you read are recorded for the right account, so it is not HttpOnly"
    );
    await expect(body).toContainText(
      "lasts as long as the session cookies and is removed when you sign out"
    );
  });

  test("discloses the cookie that remembers where an account was created from", async ({ page }) => {
    await page.goto("/privacy-policy/");
    await expect(page.locator("body")).toContainText(
      "a cookie that lasts up to a day remembers that page",
    );
  });

  test("discloses the short-lived cookie set during Google sign-in", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(body).toContainText("short-lived cookie");
    await expect(body).toContainText("about 10 minutes");
    await expect(body).toContainText(
      "used only to finish that sign-in securely"
    );
  });

  test("explains how account data is used", async ({ page }) => {
    const body = page.locator("body");
    await expect(body).toContainText("Create and secure your account");
    await expect(body).toContainText("accounts@jazzjam.app");
    await expect(body).toContainText(
      "We do not sell your account data or share it for advertising"
    );
    await expect(body).toContainText(
      "We do not use Google user data for anything other than providing your account and sign-in"
    );
  });

  test("states Limited Use of Google user data", async ({ page }) => {
    await expect(page.locator("body")).toContainText(
      "including the Limited Use requirements"
    );
    const policyLink = page.getByRole("link", {
      name: "Google API Services User Data Policy",
    });
    await expect(policyLink).toBeVisible();
    await expect(policyLink).toHaveAttribute(
      "href",
      "https://developers.google.com/terms/api-services-user-data-policy"
    );
  });

  test("explains account data retention and how to ask for deletion", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(body).toContainText(
      "We keep your account data for as long as your account exists"
    );
    await expect(body).toContainText(
      "ask us to delete your account and the data associated with it by emailing support@jazzjam.app"
    );
  });

  test("no longer claims that no user data is held", async ({ page }) => {
    const body = page.locator("body");
    await expect(body).not.toContainText(
      /we do not maintain any databases with user information/i
    );
    await expect(body).not.toContainText(/we do not maintain user databases/i);
    // Third parties (MailerLite, RevenueCat, Sentry) hold data the same way
    // the authentication provider does, so no "no other databases" claim.
    await expect(body).not.toContainText(/no other databases/i);
  });

  test("lists Supabase and Google sign-in among third-party services", async ({
    page,
  }) => {
    const services = page.locator("li").filter({
      has: page.locator("strong"),
    });
    await expect(
      services.filter({ hasText: /^Supabase:/ })
    ).toContainText("authentication provider");
    const googleSignIn = services.filter({ hasText: /^Google Sign-In:/ });
    await expect(googleSignIn).toBeVisible();
    const googlePolicyLink = googleSignIn.getByRole("link", {
      name: "Google's Privacy Policy",
    });
    await expect(googlePolicyLink).toBeVisible();
    await expect(googlePolicyLink).toHaveAttribute(
      "href",
      "https://policies.google.com/privacy"
    );
  });

  // Practice sessions (amypellegrini/jazzjamweb#116) are the first course data
  // stored against an account, so the policy names them, what they hold, where
  // they live and that they go with the account.
  test("discloses that practice sessions are stored with the account", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(
      page.getByRole("heading", { name: "Practice Sessions" })
    ).toBeVisible();
    await expect(body).toContainText(
      "when you practised, which exercise, the key, the tempo, and how many repeats"
    );
    // Other students cannot see them, but "only you" would be false: we, as the
    // operator, and Supabase, which stores them for us, can access them.
    await expect(body).toContainText(
      "Other students cannot see your practice sessions"
    );
    await expect(body).toContainText(
      "Only we, as the operator of this site, and Supabase, which stores them for us, can access them"
    );
    await expect(body).not.toContainText(
      "Only you can see your practice sessions"
    );
    await expect(
      page.locator("li").filter({
        hasText: /^Account data and practice sessions for jazzjam\.app accounts/,
      })
    ).toContainText("stored by Supabase, our authentication provider and database");
    await expect(body).toContainText(
      "deleted together with your account"
    );
    await expect(body).not.toContainText(
      /in future, link your account to your course progress/i
    );
    // The self-assessment after a drill (amypellegrini/jazzjamweb#118) is stored
    // with the session, so the policy says so.
    await expect(body).toContainText(
      "and, when you answer it, how you rated your playing in the question asked after a drill of four or more repeats"
    );
    const services = page.locator("li").filter({
      has: page.locator("strong"),
    });
    await expect(
      services.filter({ hasText: /^Supabase:/ })
    ).toContainText("practice sessions");
  });

  // The lessons a student has read are kept with the account too (amypellegrini/jazzjamweb#140).
  test("discloses that the lessons read are stored with the account", async ({ page }) => {
    const body = page.locator("body");
    await expect(page.getByRole("heading", { name: "Lessons Read" })).toBeVisible();
    await expect(body).toContainText("we record against your account that you have read it: which lesson, and when");
    await expect(body).toContainText("No lesson is recorded when you are not signed in");
    await expect(
      page.locator("li").filter({ has: page.locator("strong") }).filter({ hasText: /^Supabase:/ }),
    ).toContainText("the lessons you have read");
  });

  // Purchases on jazzjam.app go through Paddle, with RevenueCat keeping track of what was
  // bought (amypellegrini/jazzjamweb#174). Paddle takes the payment as merchant of record, so
  // card details never reach us.
  test("discloses that Paddle processes payment data for website purchases", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(
      page.getByRole("heading", { name: "Purchases on the Website" })
    ).toBeVisible();
    await expect(body).toContainText("merchant of record");
    await expect(body).toContainText(
      "Paddle collects and processes your payment details"
    );
    await expect(body).toContainText(
      "We never receive or store your card details"
    );
  });

  test("discloses what we and RevenueCat hold about a website purchase", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(body).toContainText(
      "your jazzjam.app account identifier and your account's email address"
    );
    await expect(body).toContainText(
      "what you bought, when, whether a subscription renewed, and whether it was refunded or cancelled"
    );
  });

  // What an account can open is copied to Supabase (amypellegrini/jazzjamweb#89), so Paddle and
  // RevenueCat are not the only ones holding something about a purchase.
  test("discloses that Supabase stores what the account's purchases give access to", async ({
    page,
  }) => {
    await expect(
      page.locator("li").filter({ has: page.locator("strong") }).filter({ hasText: /^Supabase:/ })
    ).toContainText(
      "For purchases on the Website, it also stores what your account has access to, the product that gives it, and the date it ends, if there is one"
    );
    await expect(
      page.locator("li").filter({ hasText: /^Payment details for purchases on the Website/ })
    ).toContainText(
      "Records of those purchases are held by Paddle and RevenueCat, and what they give your account access to is stored by Supabase"
    );
    await expect(page.locator("body")).toContainText(
      "whether a purchase was cancelled or refunded or its last payment failed"
    );
  });

  // The monthly subscription (decided 22-12-2026) is charged again at each renewal, so Paddle
  // keeps the payment method, and access ends with the subscription as well as on a refund.
  test("discloses that Paddle keeps the payment method to charge subscription renewals", async ({
    page,
  }) => {
    const body = page.locator("body");
    await expect(body).toContainText(
      "If you buy a subscription, Paddle keeps your payment method so that it can charge each renewal until you cancel"
    );
    await expect(body).toContainText(
      "take that access away after a refund or when a subscription ends"
    );
  });

  test("lists Paddle in third-party services with privacy policy link", async ({
    page,
  }) => {
    const services = page.locator("li").filter({
      has: page.locator("strong"),
    });
    const paddle = services.filter({ hasText: /^Paddle:/ });
    await expect(paddle).toContainText("merchant of record");
    const paddleLink = paddle.getByRole("link", {
      name: "Paddle's Privacy Policy",
    });
    await expect(paddleLink).toHaveAttribute(
      "href",
      "https://www.paddle.com/legal/privacy"
    );
  });

  test("says RevenueCat also manages website purchases", async ({ page }) => {
    const services = page.locator("li").filter({
      has: page.locator("strong"),
    });
    await expect(
      services.filter({ hasText: /^RevenueCat:/ })
    ).toContainText("purchases on the Website");
  });
});
