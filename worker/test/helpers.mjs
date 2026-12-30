// Shared setup for the Worker's unit tests: a Worker env wired to the in-memory
// fake Supabase and a fake RevenueCat, and helpers to carry cookies between requests like a browser.
import { handleRequest } from "../index.mjs";
import { createFakeSupabase, FAKE_ANON_KEY } from "../../tests/support/fake-supabase.mjs";
import { createFakeRevenueCat, REVENUECAT_ORIGIN } from "./fake-revenuecat.mjs";

export const ORIGIN = "https://jazzjam.app";
export const SUPABASE_URL = "https://project.supabase.test";

// Pass an existing fake as `supabase` for a second browser on the same project.
export function setup(fakeOptions = {}, supabase = createFakeSupabase({ basePath: "", ...fakeOptions })) {
  const env = {
    SUPABASE_URL,
    SUPABASE_ANON_KEY: FAKE_ANON_KEY,
    ASSETS: { fetch: async () => new Response("static page") },
  };
  // Not called until a test gives env the billing settings.
  const revenuecat = createFakeRevenueCat();
  // Supabase and RevenueCat are reached through this fetch, so the tests never touch the network.
  const fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin === REVENUECAT_ORIGIN) return revenuecat.fetch(input, init);
    if (url.origin !== SUPABASE_URL) throw new Error(`unexpected fetch to ${url}`);
    return supabase.fetch(input, init);
  };
  const jar = new Map();
  const gatedLessons = {}; // as handleRequest takes them; a test fills it in

  function cookieHeader() {
    return [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  function storeCookies(response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(";").map((part) => part.trim());
      const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
      const maxAge = attributes.find((a) => a.toLowerCase().startsWith("max-age="));
      if (maxAge && Number(maxAge.split("=")[1]) <= 0) jar.delete(name);
      else jar.set(name, value);
    }
  }

  async function request(path, { method = "GET", form, json, headers = {} } = {}) {
    const init = { method, headers: { cookie: cookieHeader(), ...headers }, redirect: "manual" };
    if (json !== undefined) {
      init.body = JSON.stringify(json);
      init.headers["content-type"] = "application/json";
      init.headers.origin ??= ORIGIN;
    }
    if (form) {
      init.body = new URLSearchParams(form);
      init.headers["content-type"] = "application/x-www-form-urlencoded";
      init.headers.origin ??= ORIGIN;
    }
    const response = await handleRequest(new Request(new URL(path, ORIGIN), init), env, { fetch, gatedLessons });
    storeCookies(response);
    return response;
  }

  async function session() {
    const response = await request("/auth/session");
    return response.json();
  }

  // Opening an email link shows a page whose button posts the link's token back, the
  // way a student's click does: the GET alone must not use the one-time token up.
  async function followEmailLink(path) {
    const page = await request(path);
    if (page.status !== 200) return page;
    const html = await page.text();
    const action = html.match(/<form method="post" action="([^"]+)"/)[1];
    const fields = Object.fromEntries(
      [...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(([, name, value]) => [name, value]),
    );
    return request(action, { method: "POST", form: fields });
  }

  return { supabase, revenuecat, env, fetch, jar, gatedLessons, request, session, followEmailLink };
}

export function location(response) {
  const value = response.headers.get("location");
  return value && new URL(value, ORIGIN);
}
