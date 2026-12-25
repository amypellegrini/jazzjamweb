import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, location } from "./helpers.mjs";

// Creating an account from a page brings the student back to that page, also when the way back
// goes through the confirmation email (amypellegrini/jazzjamweb#198). The email link cannot carry
// the page: its address must match Supabase's redirect allow-list and the email template appends
// to it (docs/supabase-setup.md). A cookie remembers it in the browser that signed up.
const EMAIL = "new.student@example.com";
const PASSWORD = "a long enough password";
const LESSON = "/courses/block-chords/sixth-diminished-scale/";

const signUp = (browser, next) =>
  browser.request("/auth/sign-up", { method: "POST", form: { email: EMAIL, password: PASSWORD, ...(next && { next }) } });
const emailLink = (supabase) => `/auth/confirm?token_hash=${supabase.latestEmail(EMAIL).token_hash}&type=email`;

test("signing up where Supabase issues a session at once returns to the page the student came from", async () => {
  const response = await signUp(setup({ confirmEmail: false }), LESSON);
  assert.equal(location(response).pathname, LESSON);
});

test("the confirmation link returns to the page the student signed up from, once", async () => {
  const browser = setup({ confirmEmail: true });
  await signUp(browser, LESSON);
  assert.equal(browser.supabase.latestEmail(EMAIL).redirect_to, "https://jazzjam.app/auth/confirm");
  const response = await browser.followEmailLink(emailLink(browser.supabase));
  assert.equal(location(response).href, `https://jazzjam.app${LESSON}`);
  assert.equal(browser.jar.has("jj_next"), false);
  assert.equal((await browser.session()).signedIn, true);
});

test("the check-your-email page keeps the way back, for signing in once confirmed elsewhere", async () => {
  const to = location(await signUp(setup({ confirmEmail: true }), LESSON));
  assert.equal(to.searchParams.get("notice"), "check_email");
  assert.equal(to.searchParams.get("next"), LESSON);
});

test("confirming in another browser still signs the student in, on the account page", async () => {
  const browser = setup({ confirmEmail: true });
  await signUp(browser, LESSON);
  const phone = setup({}, browser.supabase);
  const response = await phone.followEmailLink(emailLink(browser.supabase));
  assert.equal(location(response).pathname, "/account/");
});

test("an expired confirmation link keeps the way back on the sign-in page", async () => {
  const browser = setup({ confirmEmail: true });
  await signUp(browser, LESSON);
  const to = location(await browser.followEmailLink("/auth/confirm?token_hash=nope&type=email"));
  assert.equal(to.searchParams.get("error"), "link_expired");
  assert.equal(to.searchParams.get("next"), LESSON);
});

test("the remembered page is only ever one on this site", async () => {
  for (const next of ["https://evil.example/", "//evil.example/", "/\\evil.example/", "/\t/evil.example/", "/.//evil.example/"]) {
    const browser = setup({ confirmEmail: true });
    await signUp(browser, next);
    const response = await browser.followEmailLink(emailLink(browser.supabase));
    assert.equal(location(response).href, "https://jazzjam.app/account/", next);
    // Nor when something else on the domain planted the cookie.
    const planted = setup({ confirmEmail: true });
    await signUp(planted);
    planted.jar.set("jj_next", encodeURIComponent(next));
    const landed = await planted.followEmailLink(emailLink(planted.supabase));
    assert.equal(location(landed).href, "https://jazzjam.app/account/", next);
  }
});

test("signing up from nowhere in particular forgets an earlier page", async () => {
  const browser = setup({ confirmEmail: true });
  await signUp(browser, LESSON);
  await signUp(browser);
  const response = await browser.followEmailLink(emailLink(browser.supabase));
  assert.equal(location(response).pathname, "/account/");
});

test("a password reset ignores the remembered page", async () => {
  const browser = setup({ confirmEmail: true });
  await signUp(browser, LESSON);
  await browser.request("/auth/forgot-password", { method: "POST", form: { email: EMAIL } });
  const { token_hash: tokenHash } = browser.supabase.latestEmail(EMAIL);
  const response = await browser.followEmailLink(`/auth/confirm?token_hash=${tokenHash}&type=recovery`);
  assert.equal(location(response).pathname, "/account/reset-password/");
});

test("the remembered page is HttpOnly, Secure, SameSite=Lax and kept for a day", async () => {
  const response = await signUp(setup({ confirmEmail: true }), LESSON);
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith("jj_next="));
  for (const attribute of [/; HttpOnly/, /; Secure/, /; SameSite=Lax/, /; Max-Age=86400$/]) assert.match(cookie, attribute);
});

test("cancelling Continue with Google keeps the way back on the sign-in page", async () => {
  const browser = setup();
  await browser.request(`/auth/google?next=${encodeURIComponent(LESSON)}`);
  const to = location(await browser.request("/auth/callback?error=access_denied"));
  assert.equal(to.searchParams.get("error"), "oauth_failed");
  assert.equal(to.searchParams.get("next"), LESSON);
});
