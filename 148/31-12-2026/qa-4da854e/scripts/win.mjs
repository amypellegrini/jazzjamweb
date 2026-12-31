// S42: the main cases in the Chrome and Edge installed on Windows, headless, throwaway profile (Playwright's own temporary one).
import { chromium } from "playwright-core"; import { writeFileSync, mkdirSync } from "node:fs";
const channel = process.argv[2], O = "http://localhost:8542", rows = []; mkdirSync("shots", { recursive: true });
const b = await chromium.launch({ channel, headless: true, ignoreDefaultArgs: ["--hide-scrollbars"], args: ["--host-resolver-rules=MAP plausible.io ~NOTFOUND", "--mute-audio"] });
const urls = JSON.parse((await import("node:fs")).readFileSync("urls.json", "utf8"));
const look = () => { const el = document.querySelector("article section.drills:not([data-demo])"), H = innerHeight, W = innerWidth, wrong = [];
  const p = document.createElement("div"); p.style.cssText = "position:absolute;width:100px;height:100px;overflow-y:scroll"; document.body.append(p); const bar = p.offsetWidth - p.clientWidth; p.remove();
  if (el.offsetWidth !== el.clientWidth) wrong.push("scroll bar"); if (el.scrollHeight > el.clientHeight) wrong.push("scrolls " + (el.scrollHeight - el.clientHeight));
  for (const x of el.querySelectorAll("*")) { if (!x.checkVisibility({ visibilityProperty: true }) || (x.closest(".keyboard svg") && x.tagName !== "svg")) continue; const r = x.getBoundingClientRect(); if (r.width && r.height && (r.top < -0.5 || r.left < -0.5 || r.bottom > H + 0.5 || r.right > W + 0.5)) wrong.push("off screen " + (x.className?.baseVal ?? x.className)); }
  const k = el.querySelector(".drills-keys").getBoundingClientRect(), i = el.querySelector(".drills-score img").getBoundingClientRect(), r0 = el.getBoundingClientRect();
  if (r0.width !== W || r0.height !== H) wrong.push("not the whole screen"); if (Math.abs(k.left - (W - k.right)) > 1.5) wrong.push("not centred");
  return { wrong, bar, window: [W, H], native: document.fullscreenElement === el, column: Math.round(k.width), side: Math.round(k.left), staff: Math.round(i.width), state: el.dataset.state }; };
for (const [w, h] of [[1280, 720], [1366, 768], [1280, 800], [1440, 900], [1536, 864], [1920, 1080], [2560, 1440], [960, 540], [1024, 576], [960, 600], [1093, 614], [1280, 593], [1366, 641]]) for (const [what, url, key] of urls) {
  const row = { channel, size: `${w}x${h}`, what, seen: {} }; const c = await b.newContext({ viewport: { width: w, height: h } }); const page = await c.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(O + url); const d = page.locator("article section.drills:not([data-demo])"); await d.locator(".keyboard svg").waitFor({ state: "attached" });
    await d.locator(`.drills-keys [data-key="${key}"]`).click(); await page.waitForTimeout(500); await page.waitForFunction(() => { const i = document.querySelector("article section.drills:not([data-demo]) .drills-score img"); return i.complete && i.naturalWidth > 0; }); row.lesson = (await page.evaluate(look)).staff;
    await d.locator(".drills-full-screen").click(); await page.waitForFunction(() => document.fullscreenElement !== null, null, { timeout: 5000 }); await page.waitForTimeout(400);
    row.seen.idle = await page.evaluate(look); await page.screenshot({ path: `shots/148-S42-${channel}-${what}-${w}x${h}-idle.png` });
    for (let i = 0; i < 40 && (await d.getByRole("button", { name: "Faster" }).isEnabled()); i++) await d.getByRole("button", { name: "Faster" }).click();
    await d.getByRole("button", { name: "Play", exact: true }).click(); await page.waitForFunction(() => document.querySelector("article section.drills:not([data-demo])").dataset.block >= 1, null, { timeout: 20000 }); row.seen.playing = await page.evaluate(look);
    await page.waitForFunction(() => document.querySelector("article section.drills:not([data-demo])").dataset.state === "assess", null, { timeout: 60000 }); await page.waitForTimeout(700); row.seen.question = await page.evaluate(look); await page.screenshot({ path: `shots/148-S42-${channel}-${what}-${w}x${h}-question.png` });
    await d.locator('[data-assessment="done"]').click(); await page.waitForTimeout(700); row.seen.answered = await page.evaluate(look);
    await d.locator(".drills-full-screen").click(); await page.waitForFunction(() => document.fullscreenElement === null); await page.waitForTimeout(200);
    row.closed = await d.evaluate((el) => ({ open: el.hasAttribute("data-full-screen"), key: el.querySelector('.drills-keys [aria-checked="true"], .drills-keys [aria-pressed="true"]')?.dataset.key, bpm: el.querySelector(".drills-tempo-value").textContent }));
    row.errors = errors; row.ok = Object.values(row.seen).every((v) => !v.wrong.length && v.native && v.bar > 0 && (v.staff > row.lesson || h < 600)) && !row.closed.open && !errors.length;
  } catch (e) { row.error = String(e.message).slice(0, 300); row.ok = false; }
  rows.push(row); await c.close(); }
writeFileSync(`${channel}.json`, JSON.stringify({ version: b.version(), rows }, null, 1)); await b.close(); console.log(channel, b.version(), rows.filter((r) => r.ok).length + "/" + rows.length);
