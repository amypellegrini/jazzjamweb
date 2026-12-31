// AC7 on desktop: S33 to S38, S40, S41. Scroll bars show and take up room in these browsers (lib.mjs), and
// every measurement checks that they do. BUILD=endpoint is the site built with DRILLS_RENDER_URL: its render
// service is answered here, with the repo's stand-in renderer and stems served as files.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { launch, newPage, open, name, save, chartLoaded, box, button, waitFor, placeBox, pool, enter, leave, course, INTRO, WORKTREE, SHOTS, ORIGIN, isOpen } from "./lib.mjs";
import path from "node:path";
const BUILD = process.env.BUILD ?? "preview", TAG = process.env.TAG ?? BUILD, RENDER = "https://render.qa.example";
const { createStandinFetch } = await import(pathToFileURL(WORKTREE + "/src/assets/js/drills/standin.mjs"));
const browser = await launch(); const out = {};
const only = process.env.ONLY?.split(",");
const jobs = [];
const job = (id, row, fn) => { if (only && !only.includes(id)) return; out[id] ??= []; jobs.push(async () => { let page; try { page = await fn(row); if (page.errors.length) { row.ok = false; row.errors = page.errors; } } catch (e) { row.error = String(e.message).slice(0, 300); row.ok = false; } out[id].push(row); if (!row.ok) console.log(id, "FAIL", (id === "S43" && row.at ? JSON.stringify(Object.entries(row.at).flatMap(([z, xs]) => xs.filter((x) => x.scrolls || x.off || x.other.length).map((x) => [z, x.k, x.scrolls, x.staff, x.off, x.other]))).slice(0, 1100) : JSON.stringify(row).slice(0, 1100))); await page?.context().close(); }); };
const z = (width, height) => ({ width, height });
const SEVEN = [z(1280, 720), z(1366, 768), z(1280, 800), z(1440, 900), z(1536, 864), z(1920, 1080), z(2560, 1440)];
const MORE = [...SEVEN, z(1600, 900), z(1680, 1050), z(1920, 1200), z(3440, 1440)];
const LOW = [z(960, 540), z(1024, 576), z(960, 600), z(1093, 614), z(1280, 593), z(1366, 641)];
const urlOf = (n) => course.lessons.find((l) => l.slug === course.exercises.find((e) => e.number === n).lesson).url;
const TALLEST = course.lessons.find((l) => l.slug === course.exercises.find((e) => e.id === "block-chords/exercise-progression-descending-chord-tones").lesson).url;

/** The render service, for the build that has one. how: { delay, fail } */
export async function service(page, how = {}) {
  if (BUILD !== "endpoint") return;
  const stems = new Map(); page.asked = 0;
  const render = createStandinFetch({ createObjectURL: (blob) => { const u = `${RENDER}/stem/${stems.size}.wav`; stems.set(u, blob); return u; }, fetchScore: (p) => fetch("http://localhost:8541" + p) });
  const headers = { "access-control-allow-origin": "*" };
  await page.route(RENDER + "/**", async (route) => {
    const u = route.request().url();
    if (u.includes("/drills/events")) return route.fulfill({ status: 204, headers });
    if (stems.has(u)) return route.fulfill({ headers, contentType: "audio/wav", body: Buffer.from(await stems.get(u).arrayBuffer()) });
    page.asked++; if (how.delay) await new Promise((r) => setTimeout(r, how.delay));
    if (how.fail) return route.fulfill({ status: 502, headers, contentType: "application/json", body: '{"error":"down"}' });
    const answer = await render(u); await route.fulfill({ status: answer.status, headers, contentType: "application/json", body: await answer.text() });
  });
}
const settle = (page) => page.evaluate(() => new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(d)))));
export async function size(page, s) {
  const cdp = (page.__cdp ??= await page.context().newCDPSession(page));
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...s, deviceScaleFactor: 1, mobile: false });
  await waitFor(() => page.evaluate(([w, h]) => innerWidth === w && innerHeight === h, [s.width, s.height]), { every: 15, what: "size " + name(s) });
  await settle(page);
}
const shot = (page, file) => page.screenshot({ path: path.join(SHOTS, file) }); // only where the window was not resized: this puts it back
const pick = async (page, k) => {
  await box(page).locator(`.drills-keys [data-key="${k}"]`).evaluate((b) => b.click());
  await page.waitForFunction((k) => { const b = document.querySelector("article section.drills:not([data-demo])"), i = b.querySelector(".drills-score img"); return i.src.endsWith(`/${k}.svg`) && i.complete && i.naturalWidth > 0 && b.querySelector(".keyboard svg"); }, k, { polling: 20 });
  await page.waitForTimeout(60); await settle(page);
};
/** All that AC7 asks, measured; `wrong` lists what a user would see. */
export const see = (page) => box(page).evaluate((el) => {
  const wrong = [], W = innerWidth, H = innerHeight, screen = document.scrollingElement;
  const shown = (p) => p.checkVisibility({ visibilityProperty: true }) && p.getBoundingClientRect().width > 0 && p.getBoundingClientRect().height > 0;
  const R = (s) => el.querySelector(s).getBoundingClientRect();
  const probe = document.createElement("div"); probe.style.cssText = "position:absolute;width:100px;height:100px;overflow-y:scroll"; document.body.append(probe); const bar = probe.offsetWidth - probe.clientWidth; probe.remove();
  if (!bar) wrong.push("(the check itself: scroll bars take no room)");
  if (el.offsetWidth !== el.clientWidth || el.offsetHeight !== el.clientHeight) wrong.push("scroll bar on the drill");
  if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) wrong.push(`scrolls ${el.scrollHeight - el.clientHeight}px`);
  if (W !== screen.clientWidth || H !== screen.clientHeight) wrong.push("scroll bar on the page");
  const r0 = el.getBoundingClientRect(); if (r0.left || r0.top || Math.abs(r0.right - W) > 0.5 || Math.abs(r0.bottom - H) > 0.5) wrong.push("not the whole screen");
  for (const p of el.querySelectorAll("*")) {
    if (!shown(p) || p.closest(".keyboard svg") !== null && p.tagName !== "svg" || p.closest(".drills-spinner")) continue;
    const r = p.getBoundingClientRect(); if (r.top < -0.5 || r.left < -0.5 || r.bottom > H + 0.5 || r.right > W + 0.5) wrong.push("off screen: " + (p.className?.baseVal ?? p.className ?? p.tagName));
  }
  // Text cut off or spilling out of its button; controls too small to press.
  for (const b of el.querySelectorAll("button, p, .drills-group-label, .drills-legend li, .drills-chord, .drills-standin, .drills-error, .drills-title")) {
    if (!shown(b)) continue;
    const range = document.createRange(); range.selectNodeContents(b); const t = range.getBoundingClientRect(), r = b.getBoundingClientRect();
    if (t.width && (t.left < r.left - 1 || t.right > r.right + 1 || t.top < r.top - 3 || t.bottom > r.bottom + 3)) wrong.push("text spills: " + b.textContent.trim().slice(0, 24));
    if (b.tagName === "BUTTON" && r.height < (H < 720 ? 35.5 : 43.5)) wrong.push("small button: " + b.textContent.trim().slice(0, 24));
    if (parseFloat(getComputedStyle(b).fontSize) < 12) wrong.push("small text: " + b.textContent.trim().slice(0, 24));
  }
  // Parts over one another.
  const parts = [".drills-head", ".drills-group-label", ".drills-legend", ".drills-keys", ".drills-panel", ".drills-controls", ".drills-progress", ".drills-error", ".drills-assess", ".drills-standin"].map((s) => [s, el.querySelector(s)]).filter(([, p]) => p && shown(p)).map(([s, p]) => [s, p.getBoundingClientRect()]);
  for (const [i, [a, x]] of parts.entries()) for (const [b, y] of parts.slice(i + 1)) if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 0.6 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 0.6 && !(a === ".drills-progress" && b === ".drills-error")) wrong.push(`${a} over ${b}`);
  const inner = [".drills-panel-head", ".drills-score", ".keyboard"].map(R); for (let i = 1; i < 3; i++) if (inner[i].top < inner[i - 1].bottom - 0.6) wrong.push("the panel's parts overlap");
  const keys = R(".drills-keys"), panel = R(".drills-panel"), img = el.querySelector(".drills-score img"), staff = img.getBoundingClientRect(), head = R(".drills-head"), transport = R(".drills-transport"), kb = el.querySelector(".keyboard svg")?.getBoundingClientRect();
  const off = (r) => Math.abs(r.left - (W - r.right));
  for (const [n, r] of Object.entries({ keys, panel, staff, head, transport, ...(kb ? { kb } : {}) })) if (off(r) > 1.5) wrong.push(`${n} not centred by ${Math.round(off(r) / 2)}px`);
  if (keys.left < Math.min(60, W * 0.1) && W / H > 1.3) wrong.push("no real margin at the sides");
  const stretch = staff.width / staff.height / (img.naturalWidth / img.naturalHeight); if (img.naturalWidth && Math.abs(stretch - 1) > 0.01) wrong.push("sheet music stretched");
  if (staff.left < keys.left - 0.6 || staff.right > keys.right + 0.6) wrong.push("sheet music wider than the column");
  const last = [...el.querySelectorAll(".drills-transport *")].filter(shown).reduce((m, p) => Math.max(m, p.getBoundingClientRect().bottom), 0);
  return { wrong: [...new Set(wrong)], bar, column: Math.round(keys.width), side: Math.round(keys.left), staff: Math.round(staff.width * 10) / 10, staffHeight: Math.round(staff.height), above: Math.round(head.top), below: Math.round(H - transport.bottom), belowLast: Math.round(H - last),
    places: [".drills-head", ".drills-keys", ".drills-panel", ".drills-score", ".keyboard", ".drills-transport"].map((s) => { const r = R(s); return [r.left, r.top, r.width].map(Math.round).join(); }).join(" ") };
});
const staffIn = (page) => box(page).locator(".drills-score img").evaluate((i) => i.getBoundingClientRect().width);
const start = async (s, url, opts = {}, how) => { const page = await newPage(browser, { size: s, native: true, ...opts }); await service(page, how); await open(page, url); await chartLoaded(page); await placeBox(page, 20); page.lesson = await staffIn(page); return page; };
const state = (page) => box(page).getAttribute("data-state");
const until = (page, s, t = 60000) => waitFor(() => state(page).then((x) => x === s), { timeout: t, every: 20, what: "state " + s });

// S33: every exercise, every key, every size
for (const [n, url] of [["intro", INTRO], ...course.exercises.map((e) => [e.number, urlOf(e.number)])])
  job("S33", { exercise: n }, async (row) => {
    const page = await start(SEVEN[0], url); await enter(page, { native: true });
    const keys = await box(page).locator(".drills-keys button").evaluateAll((bs) => bs.map((b) => b.dataset.key));
    row.checked = 0; row.bad = []; row.narrowest = {};
    for (const k of keys) { await size(page, SEVEN[0]); await pick(page, k); for (const s of SEVEN) { await size(page, s); const v = await see(page); row.checked++; row.narrowest[name(s)] = Math.min(row.narrowest[name(s)] ?? 9999, v.staff); if (v.staff <= page.lesson) v.wrong.push("sheet music not larger than in the lesson"); if (v.wrong.length) row.bad.push([k, name(s), v.wrong.slice(0, 4), v.staff]); } }
    row.lesson = page.lesson; row.ok = row.checked === 84 && row.bad.length === 0; return page;
  });

// S43 (added after the first S35 run): how far the short-screen problem reaches. The browser's own full screen,
// at the sizes a display has when Windows scales it, and at the window heights of S35.
const SHORT = [["1366x768 at 125%", z(1093, 614)], ["1280x720 at 125%", z(1024, 576)], ["1920x1080 at 175%", z(1097, 617)], ["1920x1080 at 200%", z(960, 540)], ["1920x1200 at 200%", z(960, 600)], ["1920x1200 at 175%", z(1097, 686)], ["1280x800 at 125%", z(1024, 640)], ["1920x1080 at 150%", z(1280, 720)], ["window", z(1280, 593)], ["window", z(1366, 625)], ["window", z(1366, 641)], ["window", z(1280, 673)], ["window", z(1536, 730)], ["window", z(1440, 773)], ["window", z(1280, 633)], ["window", z(1280, 700)], ["narrow window", z(800, 600)], ["narrow window", z(700, 700)], ["shortest claimed", z(1280, BUILD === "endpoint" ? 468 : 488)]];
for (const [n, url] of [["intro", INTRO], ...course.exercises.map((e) => [e.number, urlOf(e.number)])])
  job("S43", { exercise: n }, async (row) => {
    const page = await start(z(1280, 720), url); await enter(page, { native: true }); row.at = {};
    for (const k of await box(page).locator(".drills-keys button").evaluateAll((bs) => bs.map((b) => b.dataset.key))) { await size(page, z(1280, 720)); await pick(page, k);
      for (const [what, s] of SHORT) { await size(page, s); const v = await see(page), scrolls = Number((v.wrong.find((w) => w.startsWith("scrolls")) ?? "scrolls 0").match(/\d+/)[0]); (row.at[`${name(s)} ${what}`] ??= []).push({ k, scrolls, staff: v.staff, off: v.wrong.some((w) => /off screen|not centred/.test(w)), other: v.wrong.filter((w) => !/scroll|off screen|not centred/.test(w)) }); } }
    row.lesson = page.lesson; row.ok = Object.values(row.at).flat().every((x) => !x.scrolls && !x.other.length && !x.off); return page;
  });

// S34: every state, shortest and tallest drill, and S41: closing after it
for (const s of [...MORE, ...LOW]) for (const [what, url, k] of [["shortest", undefined, "C"], ["tallest", TALLEST, "F"]])
  job("S34", { size: name(s), what }, async (row) => {
    const page = await start(s, url, { hurry: 10 }, { delay: 1200 });
    const lessonPlaces = () => box(page).evaluate((el) => ["", ".drills-head", ".drills-keys", ".drills-panel", ".drills-score img", ".drills-transport"].map((q) => { const r = (q ? el.querySelector(q) : el).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(); }).join(" "));
    await pick(page, k); const before = await lessonPlaces();
    await enter(page, { native: true }); row.states = {};
    const note = async (state) => { await settle(page); const v = await see(page); row.states[state] = v; if (["1280x720", "1366x768", "1440x900", "1920x1080", "2560x1440", "3440x1440", ...LOW.map(name)].includes(name(s))) await shot(page, `148-S34-${TAG}-${what}-${name(s)}-${state}.png`); };
    await note("1-idle");
    await button(page, "Play").click(); if (BUILD === "endpoint") { await until(page, "loading"); await note("2-loading"); }
    await until(page, "playing"); await settle(page); row.countIn = await box(page).locator(".drills-status-text").textContent(); await note("3-count-in");
    await waitFor(() => box(page).getAttribute("data-block").then((b) => Number(b) >= 1), { every: 10, what: "music" }); await note("4-playing");
    await until(page, "assess"); await page.waitForTimeout(120); await note("5-question");
    await page.waitForTimeout(550); await box(page).locator('[data-assessment="done"]').click(); await until(page, "idle"); await page.waitForTimeout(100); await note("6-answered");
    const all = Object.values(row.states); row.same = new Set(all.map((v) => v.places)).size === 1; row.lesson = page.lesson;
    const wrong = all.flatMap((v) => v.wrong), larger = all.every((v) => v.staff > page.lesson);
    await leave(page, "button"); await page.waitForTimeout(200); row.closedSame = (await lessonPlaces()) === before; if (!row.closedSame) row.closed = [before, await lessonPlaces()];
    row.ok = wrong.length === 0 && row.same && (larger || LOW.includes(s)) && row.closedSame; row.wrong = [...new Set(wrong)]; return page;
  });

// S35: a browser window's own heights, where the browser refuses its own full screen
for (const [screen, s] of [["1280x720", z(1280, 593)], ["1280x720, one bar", z(1280, 633)], ["1366x768", z(1366, 641)], ["1366x768, taskbar", z(1366, 625)], ["1280x800", z(1280, 673)], ["1440x900", z(1440, 773)], ["1536x864", z(1536, 730)], ["1920x1080", z(1920, 945)], ["2560x1440", z(2560, 1305)], ["1920x1080 at 175%", z(1097, 617)]])
  for (const [what, url, k] of [["shortest", undefined, "C"], ["tallest", TALLEST, "F"]])
    job("S35", { screen, size: name(s), what }, async (row) => {
      const page = await start(s, url, { native: "refuse", hurry: 20 }); await enter(page); await pick(page, k);
      row.idle = await see(page); await shot(page, `148-S35-${TAG}-${what}-${name(s)}.png`);
      await button(page, "Play").evaluate((b) => b.click()); await until(page, "assess"); await page.waitForTimeout(120); row.question = await see(page);
      row.lesson = page.lesson; row.larger = row.idle.staff > page.lesson; row.ok = !row.idle.wrong.length && !row.question.wrong.length; return page;
    });

// S36: the window changes size with full screen open
for (const [what, url, k] of [["shortest", undefined, "C"], ["tallest", TALLEST, "F"]]) for (const native of [true, false]) for (const during of ["idle", "playing", "question"])
  job("S36", { what, native, during }, async (row) => {
    const page = await start(native ? z(1280, 720) : z(960, 540), url, { native, hurry: during === "question" ? 40 : 1 }); await enter(page, { native }); await pick(page, k);
    if (during !== "idle") { await button(page, "8×").click(); if (during === "question") await button(page, "4×").click(); await button(page, "Play").click(); await until(page, during === "question" ? "assess" : "playing"); }
    row.bad = []; const first = {};
    for (const s of [z(1920, 1080), z(1366, 768), z(2560, 1440), z(1280, 720), z(1000, 900), z(1024, 768), z(1280, 500), z(960, 540), z(1280, 593), z(1093, 614), z(1536, 864), z(700, 1000), z(1440, 900), z(375, 667), z(1280, 800), z(1920, 1080), z(1280, 720)]) {
      await size(page, s); await settle(page); if (s.width < 800) continue; // passed through only
      const v = await see(page); if (v.wrong.length) row.bad.push([name(s), v.wrong]);
      if (first[name(s)] && first[name(s)] !== v.places) row.bad.push([name(s), "another layout than the first time", first[name(s)], v.places]); first[name(s)] ??= v.places;
    }
    row.state = await state(page); row.ok = !row.bad.length && row.state === { idle: "idle", playing: "playing", question: "assess" }[during]; return page;
  });

// S37: what changes the text
for (const s of [...SEVEN, ...LOW]) for (const [what, url] of [["shortest", undefined], ["tallest", TALLEST]])
  job("S37", { size: name(s), what }, async (row) => {
    const page = await start(s, url, { hurry: 60 }); await enter(page, { native: true }); await pick(page, "F"); const home = await see(page); row.bad = [];
    const check = async (w) => { await settle(page); const v = await see(page); if (v.wrong.length) row.bad.push([w, v.wrong]); if (v.places !== home.places) row.bad.push([w, "moved", home.places, v.places]); };
    for (const direction of ["Faster", "Slower"]) while (await button(page, direction).isEnabled()) { await button(page, direction).evaluate((b) => b.click()); await check(await box(page).locator(".drills-tempo-value").textContent() + " bpm"); }
    while (await button(page, "Faster").isEnabled()) await button(page, "Faster").evaluate((b) => b.click());
    await button(page, "Piano").click(); await check("piano muted"); await button(page, "Backing").click(); await check("both muted");
    for (const [i, k] of ["C", "Db", "Gb", "F"].entries()) { if (!(await box(page).locator(`.drills-keys [data-key="${k}"]`).count())) continue; await pick(page, k); await button(page, "Play").click(); await until(page, "assess"); await page.waitForTimeout(560); if (k === "F") await check("question at 240"); await box(page).locator(`[data-assessment="${["done", "progress", "attempted", "done"][i]}"]`).click(); await until(page, "idle"); await page.waitForTimeout(520); }
    await check("keys answered"); await shot(page, `148-S37-${TAG}-${what}-${name(s)}-answered-muted-240.png`);
    row.ok = !row.bad.length; return page;
  });

// S38: files late or missing; the audio fails
for (const s of [z(1280, 720), z(1920, 1080), z(960, 540), z(1280, 593)]) for (const what of ["chart late", "chart fails", "music late", "audio fails"])
  job("S38", { size: name(s), what }, async (row) => {
    const page = await start(s, TALLEST, {}, { fail: what === "audio fails" }); await enter(page, { native: true });
    if (what.startsWith("chart")) await page.route("**/*.keyboard.svg", async (r) => { if (what === "chart fails") return r.abort(); await new Promise((d) => setTimeout(d, 1200)); await r.continue(); });
    if (what === "music late") await page.route("**/F.svg", async (r) => { await new Promise((d) => setTimeout(d, 1200)); await r.continue(); });
    if (what === "audio fails" && BUILD !== "endpoint") await page.route("**/*.musicxml", (r) => r.abort());
    if (what === "audio fails") { await button(page, "Play").click(); await box(page).locator(".drills-error").waitFor({ state: "visible" }); await settle(page); row.message = await box(page).locator(".drills-error").textContent(); row.seen = [await see(page)]; await shot(page, `148-S38-${TAG}-${name(s)}-audio-error.png`); }
    else { await box(page).locator('.drills-keys [data-key="F"]').click(); await page.waitForTimeout(500); row.seen = [await see(page)]; await shot(page, `148-S38-${TAG}-${name(s)}-${what.replace(" ", "-")}-waiting.png`); await page.waitForTimeout(1500); row.seen.push(await see(page)); }
    row.wrong = row.seen.map((v) => v.wrong); row.ok = row.wrong.every((w) => !w.length); return page;
  });
// S44: every height from 800 to 440px, one pixel at a time: where scrolling starts, and that nothing jumps
for (const w of [960, 1280, 1920]) for (const [what, url, k] of [["shortest", undefined, "C"], ["tallest", TALLEST, "F"]])
  job("S44", { width: w, what }, async (row) => {
    const page = await start(z(w, 800), url); await enter(page, { native: true }); await pick(page, k); row.bad = []; row.jumps = []; let last = null; row.scrollsFrom = null; row.smallerFrom = null; row.font = 99;
    for (let h = 800; h >= 440; h--) { await size(page, z(w, h)); const v = await see(page); const scrolls = v.wrong.some((x) => /scroll/.test(x));
      if (scrolls) row.scrollsFrom ??= h; else if (row.scrollsFrom) row.bad.push([h, "scroll comes and goes"]);
      if (!scrolls && v.wrong.length) row.bad.push([h, v.wrong]);
      if (v.staff <= page.lesson) row.smallerFrom ??= h;
      if (last && !scrolls && Math.abs(v.staff - last.staff) > 6) row.jumps.push([h, last.staff, v.staff]); last = v;
      row.font = Math.min(row.font, await box(page).evaluate((el) => Math.min(...[...el.querySelectorAll("button, p, h2, li, .drills-group-label")].filter((x) => x.checkVisibility({ visibilityProperty: true })).map((x) => parseFloat(getComputedStyle(x).fontSize))))); }
    row.ok = !row.bad.length && !row.jumps.length && (row.scrollsFrom === null || row.scrollsFrom < (BUILD === "endpoint" ? 468 : 488)); return page;
  });

// S45: shorter still, where the box may scroll: every button can be brought into view and pressed, in each state
for (const s of [z(1280, 440), z(1280, 380), z(960, 440)])
  job("S45", { size: name(s) }, async (row) => {
    const page = await start(s, TALLEST, { hurry: 20 }); await enter(page, { native: true }); await pick(page, "F"); row.unreachable = [];
    const reach = async (state) => { for (const b of await box(page).locator("button").all()) { if (!(await b.isVisible()) || !(await b.isEnabled())) continue; await b.scrollIntoViewIfNeeded(); const hit = await b.evaluate((x) => { const r = x.getBoundingClientRect(), t = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return r.top >= -1 && r.bottom <= innerHeight + 1 && x.contains(t); }); if (!hit) row.unreachable.push([state, await b.textContent()]); } };
    await reach("idle"); await button(page, "Play").click(); await until(page, "playing"); await reach("playing"); await until(page, "assess"); await page.waitForTimeout(600); await reach("question"); await box(page).locator('[data-assessment="done"]').click(); await until(page, "idle"); await leave(page, "button"); row.ok = !row.unreachable.length; return page;
  });
await pool(jobs, Number(process.env.POOL ?? 4)); save(`desk-${TAG}${only ? "-" + only.join("-") : ""}.json`, out); console.log(browser.version()); await browser.close();
for (const [id, rows] of Object.entries(out)) console.log(id, `${rows.filter((r) => r.ok).length}/${rows.length} ok`);
