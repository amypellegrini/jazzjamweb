// QA driver for jazzjamweb#118 (kept outside the repo). Usage: node qa.mjs <worktree> <outdir>
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const [worktree, outdir] = process.argv.slice(2);
const require = createRequire(path.join(worktree, "package.json"));
const { chromium } = require("@playwright/test");

const SITE = "http://localhost:8084";
const AUTH = "http://localhost:8797";
const FAKE = `${AUTH}/__fake-supabase`;
const LESSON = "/courses/block-chords/building-block-chords/";
const EXERCISE = "block-chords/c6-positions";
const shots = path.join(outdir, "shots");
fs.mkdirSync(shots, { recursive: true });

const results = [];
const log = (...a) => console.log(...a);
const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;

const browser = await chromium.launch({
  args: ["--host-resolver-rules=MAP plausible.io ~NOTFOUND", "--disable-audio-output"],
});

const box = (page) => page.locator("article section.drills").first();
const btn = (page, name) => box(page).getByRole("button", { name, exact: true });
const keyBtn = (page, k) => box(page).locator(`.drills-keys button[data-key="${k}"]`);
const question = (page) => box(page).locator(".drills-assess");
const state = (page) => box(page).getAttribute("data-state");
const waitState = (page, s, timeout = 60000) =>
  page.waitForFunction(
    (want) => document.querySelector("article section.drills")?.dataset.state === want,
    s,
    { timeout },
  );
const waitStatus = (page, text, timeout = 60000) =>
  page.waitForFunction(
    (want) => document.querySelector("article section.drills .drills-status-text")?.textContent === want,
    text,
    { timeout },
  );

async function newPage(context, origin = SITE) {
  const page = await context.newPage();
  page.qaConsole = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") page.qaConsole.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => page.qaConsole.push(`pageerror: ${e.message}`));
  await page.route("https://plausible.io/**", (route) => route.fulfill({ body: "" }));
  await page.goto(origin + LESSON);
  await waitState(page, "idle");
  await box(page).scrollIntoViewIfNeeded();
  return page;
}

async function setTempo(page, target) {
  const read = async () => Number(await box(page).locator(".drills-tempo-value").textContent());
  for (let i = 0; i < 200 && (await read()) < target; i++) await btn(page, "Faster").click();
  for (let i = 0; i < 200 && (await read()) > target; i++) await btn(page, "Slower").click();
  return read();
}

async function playToEnd(page, { key, tempo = 240, repeats = "4×", expect = "assess" }) {
  if (key) await keyBtn(page, key).click();
  const got = await setTempo(page, tempo);
  await btn(page, repeats).click();
  await btn(page, "Play").click();
  await waitState(page, "playing");
  await waitState(page, expect, 90000);
  return got;
}

async function keyInfo(page, k) {
  return keyBtn(page, k).evaluate((el) => ({
    status: el.dataset.status ?? null,
    aria: el.getAttribute("aria-label"),
    tempo: el.querySelector(".drills-key-tempo").textContent,
    bg: getComputedStyle(el).backgroundColor,
    color: getComputedStyle(el).color,
    border: getComputedStyle(el).borderTopColor,
  }));
}

const questionInfo = (page) =>
  question(page).evaluate((el) => ({
    hidden: el.hidden,
    visible: !!(el.offsetWidth || el.offsetHeight),
    text: el.querySelector(".drills-assess-question").textContent.trim(),
    answers: [...el.querySelectorAll("button")].map((b) => b.textContent.trim()),
    values: [...el.querySelectorAll("button")].map((b) => b.dataset.assessment),
  }));

const shot = (page, name) => box(page).screenshot({ path: path.join(shots, `118-${name}.png`) });

async function signIn(context, email) {
  const response = await context.request.post(`${FAKE}/__control/sessions`, { data: { email } });
  const session = await response.json();
  await context.addCookies([
    { name: "jj_at", value: session.access_token, url: AUTH, httpOnly: true, secure: true, sameSite: "Lax" },
    { name: "jj_rt", value: session.refresh_token, url: AUTH, httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
}

const apiPost = (context, data) =>
  context.request.post(`${AUTH}/api/practice-sessions`, { data, headers: { origin: AUTH } });

function check(observed, cond, label) {
  observed.checks.push({ label, ok: !!cond });
  if (!cond) observed.ok = false;
}

async function scenario(id, fn) {
  if (only && !only.has(id)) return;
  const observed = { id, ok: true, checks: [], notes: {} };
  const context = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
  try {
    await fn(context, observed);
  } catch (error) {
    observed.ok = false;
    observed.error = String(error?.stack ?? error).slice(0, 1500);
  }
  const consoles = context.pages().flatMap((p) => p.qaConsole ?? []);
  if (consoles.length) observed.console = [...new Set(consoles)];
  await context.close();
  results.push(observed);
  log(JSON.stringify(observed, null, 1));
  fs.writeFileSync(path.join(outdir, `results${only ? "-" + [...only].join("_") : ""}.json`), JSON.stringify(results, null, 2));
}

const email = (tag) => `qa118-${tag}-${Date.now()}@example.com`;
const YES = "Yes, I can play at least 4 reps without mistakes";
const ALMOST = "Almost, I had a few mistakes (I need more reps)";
const CANT = "I can't play this exercise (too difficult)";
const LABELS = [YES, ALMOST, CANT];
const Q = (t) => `Were you able to play at least 4 reps at ${t} bpm without committing mistakes?`;

// S1, S4, S5, S7 — one run in Eb at 240, 4x, signed out.
await scenario("S1_S4_S5_S7", async (context, o) => {
  const page = await newPage(context);
  o.notes.questionBefore = await questionInfo(page);
  check(o, o.notes.questionBefore.hidden && !o.notes.questionBefore.visible, "question hidden before any run");
  o.notes.ebBefore = await keyInfo(page, "Eb");
  await shot(page, "S1-1-entry");
  await playToEnd(page, { key: "Eb", tempo: 240, repeats: "4×" });
  const q = (o.notes.question = await questionInfo(page));
  await shot(page, "S1-2-question");
  check(o, q.visible && q.text === Q(240), "S1 question text with the run's tempo 240");
  check(o, q.answers.length === 3, "S4 exactly three answers");
  check(o, JSON.stringify(q.answers) === JSON.stringify(LABELS), "S4 labels character for character, in order");
  // S5: controls locked.
  o.notes.locked = await box(page).evaluate((el) =>
    [...el.querySelectorAll(".drills-keys button, .drills-step, .drills-repeats button, .drills-play")].map(
      (b) => `${b.textContent.trim().slice(0, 12)}:${b.disabled}`,
    ),
  );
  check(o, o.notes.locked.every((s) => s.endsWith(":true")), "S5 key/tempo/repeats/Play disabled while asked");
  await question(page).getByRole("button", { name: YES, exact: true }).click();
  await waitState(page, "idle");
  const after = await questionInfo(page);
  check(o, after.hidden && !after.visible, "S5 question closes on answer");
  check(o, await btn(page, "Play").isEnabled(), "S5 Play enabled again");
  o.notes.ebAfter = await keyInfo(page, "Eb");
  o.notes.cAfter = await keyInfo(page, "C");
  await shot(page, "S7-3-key-coloured");
  check(o, o.notes.ebAfter.status === "done" && o.notes.ebAfter.bg !== o.notes.ebBefore.bg, "S7 Eb coloured Done");
  check(o, o.notes.cAfter.status === null, "S7 other key unchanged");
});

// S2 — a different tempo.
await scenario("S2", async (context, o) => {
  const page = await newPage(context);
  const tempo = await playToEnd(page, { key: "C", tempo: 230, repeats: "4×" });
  o.notes.tempo = tempo;
  const q = (o.notes.question = await questionInfo(page));
  await shot(page, "S2-question-230");
  check(o, tempo !== 240 && q.text === Q(tempo), "question names the run's own tempo");
  await question(page).getByRole("button", { name: /^Almost/ }).click();
  o.notes.c = await keyInfo(page, "C");
  check(o, o.notes.c.aria?.includes(`${tempo} bpm`), "key records that tempo");
});

// S3 — 8x stopped in repeat 5.
await scenario("S3", async (context, o) => {
  const page = await newPage(context);
  await setTempo(page, 240);
  await btn(page, "8×").click();
  await btn(page, "Play").click();
  await waitStatus(page, "Repeat 5 of 8");
  await btn(page, "Stop").click();
  o.notes.state = await state(page);
  o.notes.question = await questionInfo(page);
  await shot(page, "S3-stopped-in-repeat-5");
  check(o, o.notes.state === "assess" && o.notes.question.text === Q(240), "question after stop with 4 complete");
});

// S6 — 320px.
await scenario("S6", async (context, o) => {
  const page = await newPage(context);
  await page.setViewportSize({ width: 320, height: 844 });
  await playToEnd(page, { key: "C", tempo: 240, repeats: "4×" });
  await question(page).scrollIntoViewIfNeeded();
  o.notes.overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  const frame = await box(page).boundingBox();
  o.notes.answers = [];
  for (const a of await question(page).getByRole("button").all()) {
    const r = await a.boundingBox();
    o.notes.answers.push({ x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height), visible: await a.isVisible() });
    check(o, r.x >= frame.x && r.x + r.width <= frame.x + frame.width && (await a.isVisible()), "answer inside the box");
  }
  await page.screenshot({ path: path.join(shots, "118-S6-320px.png") });
  check(o, o.notes.overflow === false, "no horizontal overflow at 320px");
  check(o, o.notes.answers.length === 3, "three answers at 320px");
});

// S8, S9 — legend, and three answers on three keys.
await scenario("S8_S9", async (context, o) => {
  const page = await newPage(context);
  const legend = async () =>
    box(page).locator(".drills-legend").evaluate((el) => ({
      visible: !!(el.offsetWidth || el.offsetHeight),
      items: [...el.querySelectorAll("li")].map((li) => ({
        label: li.textContent.trim(),
        swatch: getComputedStyle(li.querySelector(".drills-swatch")).backgroundColor,
        swatchBorder: getComputedStyle(li.querySelector(".drills-swatch")).borderTopColor,
      })),
    }));
  o.notes.legend = await legend();
  o.notes.unstarted = await keyInfo(page, "C");
  await shot(page, "S9-legend-before");
  check(o, o.notes.legend.visible, "S9 legend visible");
  check(
    o,
    JSON.stringify(o.notes.legend.items.map((i) => i.label)) ===
      JSON.stringify(["Done", "In progress", "Attempted", "Not started"]),
    "S9 legend labels",
  );
  const plan = [
    ["D", YES, "done", "Done"],
    ["F", /^Almost/, "progress", "In progress"],
    ["G", /^I can't/, "attempted", "Attempted"],
  ];
  o.notes.keys = {};
  for (const [k, name, status, label] of plan) {
    await playToEnd(page, { key: k, tempo: 240, repeats: "4×" });
    await question(page).getByRole("button", typeof name === "string" ? { name, exact: true } : { name }).click();
    await waitState(page, "idle");
    const info = (o.notes.keys[k] = await keyInfo(page, k));
    const swatch = o.notes.legend.items.find((i) => i.label === label).swatch;
    check(o, info.status === status && info.bg === swatch, `S8 ${k} = ${status}, colour equals the "${label}" swatch`);
  }
  const bgs = Object.values(o.notes.keys).map((i) => i.bg);
  check(o, new Set([...bgs, o.notes.unstarted.bg]).size === 4, "S8 four distinct colours incl. not started");
  check(
    o,
    o.notes.unstarted.bg === o.notes.legend.items[3].swatch,
    "S9 un-started key colour equals the Not started swatch",
  );
  await shot(page, "S8-three-statuses");
});

// S10, S11, S12 — signed in, stored, reload, come back later, other student.
await scenario("S10_S11_S12", async (context, o) => {
  const who = email("a");
  await signIn(context, who);
  const page = await newPage(context, AUTH);
  o.notes.abBefore = await keyInfo(page, "Ab");
  await playToEnd(page, { key: "Ab", tempo: 240, repeats: "4×" });
  const stored = page.waitForResponse(
    (r) => r.url().endsWith("/api/practice-sessions") && r.request().method() === "POST",
  );
  await question(page).getByRole("button", { name: /^Almost/ }).click();
  const response = await stored;
  o.notes.post = { status: response.status(), sent: response.request().postDataJSON() };
  check(o, response.status() === 201, "S10 POST 201");
  check(o, o.notes.post.sent.assessment === "progress" && o.notes.post.sent.key === "Ab", "S10 answer sent");
  o.notes.abAnswered = await keyInfo(page, "Ab");
  await shot(page, "S10-1-answered");
  await page.reload();
  await waitState(page, "idle");
  await page.waitForFunction(() => document.querySelector('.drills-keys button[data-key="Ab"]').dataset.status, null, { timeout: 15000 });
  await box(page).scrollIntoViewIfNeeded();
  o.notes.abReloaded = await keyInfo(page, "Ab");
  o.notes.cReloaded = await keyInfo(page, "C");
  await shot(page, "S10-2-after-reload");
  check(o, o.notes.abReloaded.status === "progress" && o.notes.abReloaded.aria === "A♭6, in progress at 240 bpm", "S10 status survives reload");
  check(o, o.notes.abReloaded.bg === o.notes.abAnswered.bg, "S10 same colour after reload");
  check(o, o.notes.cReloaded.status === null, "S10 other keys still not started");

  // S11: a fresh context, signed in again as the same student.
  const later = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
  await signIn(later, who);
  const page2 = await newPage(later, AUTH);
  await page2.waitForFunction(() => document.querySelector('.drills-keys button[data-key="Ab"]').dataset.status, null, { timeout: 15000 }).catch(() => {});
  o.notes.abLater = await keyInfo(page2, "Ab");
  await shot(page2, "S11-fresh-context");
  check(o, o.notes.abLater.status === "progress", "S11 status shown in a fresh signed-in context");
  await later.close();

  // S12: another student.
  const other = await browser.newContext({ viewport: { width: 1100, height: 1000 } });
  await signIn(other, email("b"));
  const page3 = await newPage(other, AUTH);
  await page3.waitForTimeout(1500);
  o.notes.otherStatuses = await box(page3).evaluate((el) =>
    [...el.querySelectorAll(".drills-keys button")].map((b) => b.dataset.status ?? null),
  );
  await shot(page3, "S12-other-student");
  check(o, o.notes.otherStatuses.every((s) => s === null), "S12 another student sees all keys not started");
  await other.close();
});

// S13 — signed out.
await scenario("S13", async (context, o) => {
  const page = await newPage(context);
  const posts = [];
  page.on("request", (r) => r.url().includes("/api/practice-sessions") && posts.push(`${r.method()}`));
  await playToEnd(page, { key: "Bb", tempo: 240, repeats: "4×" });
  await question(page).getByRole("button", { name: YES, exact: true }).click();
  await waitState(page, "idle");
  o.notes.answered = await keyInfo(page, "Bb");
  await page.waitForTimeout(500);
  o.notes.requestsAfterAnswer = posts.slice();
  await page.reload();
  await waitState(page, "idle");
  await page.waitForTimeout(1500);
  o.notes.reloaded = await keyInfo(page, "Bb");
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, "S13-signed-out-after-reload");
  check(o, o.notes.answered.status === "done", "signed out: key coloured on the page");
  check(o, !posts.includes("POST"), "signed out: no POST made");
  o.notes.observation = `after reload status=${o.notes.reloaded.status}`;
});

// S14 — API negatives.
await scenario("S14", async (context, o) => {
  const out = await browser.newContext();
  const r0 = await apiPost(out, { exerciseId: EXERCISE, key: "C", tempoBpm: 100, repeats: 4, assessment: "done" });
  o.notes.signedOut = r0.status();
  check(o, r0.status() === 401, "signed out POST → 401");
  await out.close();
  await signIn(context, email("neg"));
  const cases = {
    threeRepeats: { exerciseId: EXERCISE, key: "C", tempoBpm: 100, repeats: 3, assessment: "done" },
    unknownAnswer: { exerciseId: EXERCISE, key: "C", tempoBpm: 100, repeats: 4, assessment: "great" },
    nullAnswer: { exerciseId: EXERCISE, key: "C", tempoBpm: 100, repeats: 4, assessment: null },
  };
  for (const [name, data] of Object.entries(cases)) {
    const r = await apiPost(context, data);
    o.notes[name] = { status: r.status(), body: await r.text() };
    check(o, r.status() === 400, `${name} → 400`);
  }
  const list = await (await context.request.get(`${AUTH}/api/practice-sessions`)).json();
  o.notes.storedAfter = list.sessions.length;
  check(o, list.sessions.length === 0, "nothing stored by the rejected posts");
  const ok = await apiPost(context, { exerciseId: EXERCISE, key: "C", tempoBpm: 100, repeats: 4, assessment: "done" });
  o.notes.valid = ok.status();
  check(o, ok.status() === 201, "a valid answer → 201");
});

// S16, S17, S18 — under four repeats.
await scenario("S16_S17_S18", async (context, o) => {
  const page = await newPage(context);
  await playToEnd(page, { key: "E", tempo: 240, repeats: "1×", expect: "idle" });
  o.notes.s16 = { state: await state(page), question: await questionInfo(page), key: await keyInfo(page, "E") };
  await shot(page, "S16-1x-finished");
  check(o, o.notes.s16.state === "idle" && o.notes.s16.question.hidden && !o.notes.s16.question.visible, "S16 no question after 1×");
  check(o, o.notes.s16.key.status === null, "S16 key unchanged");

  // also 2× to the end, if offered
  const options = await box(page).locator(".drills-repeats button").allTextContents();
  o.notes.repeatOptions = options;
  for (const opt of options.filter((t) => parseInt(t) < 4 && t !== "1×")) {
    await playToEnd(page, { tempo: 240, repeats: opt, expect: "idle" });
    const q = await questionInfo(page);
    o.notes[`s16_${opt}`] = q.hidden;
    check(o, q.hidden, `S16 no question after ${opt}`);
  }

  await btn(page, "8×").click();
  await btn(page, "Play").click();
  await waitStatus(page, "Repeat 4 of 8");
  await btn(page, "Stop").click();
  o.notes.s17 = { state: await state(page), question: await questionInfo(page) };
  await shot(page, "S17-stopped-in-repeat-4");
  check(o, o.notes.s17.state === "idle" && o.notes.s17.question.hidden, "S17 no question when stopped in repeat 4");

  await btn(page, "4×").click();
  await btn(page, "Play").click();
  await waitState(page, "playing");
  o.notes.s18Status = await box(page).locator(".drills-status-text").textContent();
  await btn(page, "Stop").click();
  o.notes.s18 = { state: await state(page), question: await questionInfo(page) };
  check(o, o.notes.s18.state === "idle" && o.notes.s18.question.hidden, "S18 no question when stopped at the start");
  await shot(page, "S18-stopped-at-start");
});

// S19 — replace on the page (signed out).
await scenario("S19", async (context, o) => {
  const page = await newPage(context);
  const steps = [
    [YES, "done", true],
    [/^I can't/, "attempted", false],
    [/^Almost/, "progress", false],
  ];
  o.notes.sequence = [];
  let n = 0;
  for (const [name, status, exact] of steps) {
    await playToEnd(page, { key: "A", tempo: 240, repeats: "4×" });
    await question(page).getByRole("button", exact ? { name, exact: true } : { name }).click();
    await waitState(page, "idle");
    const info = await keyInfo(page, "A");
    o.notes.sequence.push(info);
    await shot(page, `S19-${++n}-${status}`);
    check(o, info.status === status, `answer ${n} → ${status}`);
  }
  check(o, new Set(o.notes.sequence.map((i) => i.bg)).size === 3, "each new answer changed the colour");
});

// S20, S21 — replace survives reload; an un-asked run leaves it alone.
await scenario("S20_S21", async (context, o) => {
  await signIn(context, email("c"));
  const page = await newPage(context, AUTH);
  const answer = async (name, tempo) => {
    await playToEnd(page, { key: "B", tempo, repeats: "4×" });
    const stored = page.waitForResponse((r) => r.url().endsWith("/api/practice-sessions") && r.request().method() === "POST");
    await question(page).getByRole("button", { name }).click();
    return (await stored).status();
  };
  o.notes.post1 = await answer(/^I can't/, 240);
  o.notes.after1 = await keyInfo(page, "B");
  await shot(page, "S20-1-first-answer");
  await page.reload();
  await waitState(page, "idle");
  await page.waitForFunction(() => document.querySelector('.drills-keys button[data-key="B"]').dataset.status, null, { timeout: 15000 });
  o.notes.reload1 = await keyInfo(page, "B");
  check(o, o.notes.reload1.status === "attempted", "S20 first answer stored (MV3)");
  o.notes.post2 = await answer(YES, 230);
  o.notes.after2 = await keyInfo(page, "B");
  check(o, o.notes.after2.status === "done" && o.notes.after2.bg !== o.notes.after1.bg, "S20 answering again changes the colour (MV4)");
  await page.reload();
  await waitState(page, "idle");
  await page.waitForFunction(() => document.querySelector('.drills-keys button[data-key="B"]').dataset.status, null, { timeout: 15000 });
  await box(page).scrollIntoViewIfNeeded();
  o.notes.reload2 = await keyInfo(page, "B");
  await shot(page, "S20-2-newest-after-reload");
  check(o, o.notes.reload2.status === "done" && o.notes.reload2.aria.includes("230 bpm"), "S20 newest answer after reload");

  // S21: an un-asked run in the same key (1× in the page, and a plain stored session).
  await playToEnd(page, { key: "B", tempo: 240, repeats: "1×", expect: "idle" });
  o.notes.afterShortRun = await keyInfo(page, "B");
  const plain = await apiPost(context, { exerciseId: EXERCISE, key: "B", tempoBpm: 200, repeats: 2 });
  o.notes.plainSession = plain.status();
  await page.reload();
  await waitState(page, "idle");
  await page.waitForFunction(() => document.querySelector('.drills-keys button[data-key="B"]').dataset.status, null, { timeout: 15000 });
  o.notes.reload3 = await keyInfo(page, "B");
  const list = await (await context.request.get(`${AUTH}/api/practice-sessions`)).json();
  o.notes.sessions = list.sessions.map((s) => `${s.key} ${s.tempo_bpm}bpm x${s.repeats} ${s.assessment}`);
  o.notes.standingB = list.standing?.[EXERCISE]?.B;
  check(o, o.notes.afterShortRun.status === "done", "S21 short run leaves the colour on the page");
  check(o, plain.status() === 201 && o.notes.reload3.status === "done" && o.notes.reload3.aria.includes("230 bpm"), "S21 un-asked session leaves the stored status");
});

await browser.close();
const failed = results.filter((r) => !r.ok).map((r) => r.id);
log(`\nDONE ${results.length} groups, failed: ${failed.join(", ") || "none"}`);
