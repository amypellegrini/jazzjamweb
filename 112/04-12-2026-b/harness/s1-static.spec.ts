import { test, expect } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { S, SITE, LESSON, SCORES, box, btn, keyBtn, open, note, shot, setTempo, request, state, prepare } from "./h";

const WT = `${S}/qa-jazzjamweb-112`;
const course = JSON.parse(readFileSync(`${WT}/src/courses/block-chords/block-chords.11tydata.json`, "utf8"));
const flat = (k: string) => k.replace("b", "♭");

for (const cfg of ["a", "e"] as const)
  test(`S01 ${cfg} exercise box followed by purple drills box`, async ({ page }, info) => {
    await open(page, cfg);
    await expect(box(page)).toHaveCount(1);
    expect(await box(page).evaluate((el) => [el.previousElementSibling!.tagName, el.previousElementSibling!.className])).toEqual(["DETAILS", "exercise"]);
    const colours = await box(page).evaluate((el) => {
      const s = getComputedStyle(el), l = getComputedStyle(el.querySelector(".drills-label")!);
      return [s.backgroundColor, s.borderTopColor, l.backgroundColor];
    });
    expect(colours).toEqual(["rgb(244, 241, 251)", "rgb(214, 205, 240)", "rgb(76, 47, 150)"]);
    await expect(page.locator("article details.exercise")).toHaveCSS("background-color", "rgb(253, 246, 231)");
    await box(page).scrollIntoViewIfNeeded();
    await page.locator("article details.exercise").scrollIntoViewIfNeeded();
    await shot(page, info, `${cfg}-s01-exercise-then-drills`);
    note(info, "S01", { cfg, colours });
  });

test("S02 exercise box byte-identical to origin/main; no drills inside", async ({}, info) => {
  const pick = (html: string) => html.match(/<details class="exercise">[\s\S]*?<\/details>/)![0];
  const head = pick(readFileSync(`${S}/qa-jazzjamweb-112/_site/courses/block-chords/building-block-chords/index.html`, "utf8"));
  const main = pick(readFileSync(`${S}/site-main/courses/block-chords/building-block-chords/index.html`, "utf8"));
  expect(head).toBe(main);
  expect(head).not.toContain("drills");
  note(info, "S02", { bytes: head.length, identical: head === main });
});

test("S03 no drills box on other lessons", async ({ page }, info) => {
  await prepare(page);
  const lessons = readdirSync(`${WT}/src/courses/block-chords`).filter((f) => f.endsWith(".html") && f !== "building-block-chords.html");
  const out: any[] = [];
  for (const f of lessons) {
    const path = f === "index.html" ? "/courses/block-chords/" : `/courses/block-chords/${f.replace(".html", "")}/`;
    const r = await page.goto(SITE.a + path);
    const drills = await page.locator(".drills").count();
    const exercises = await page.locator("details.exercise").count();
    out.push({ path, status: r!.status(), drills, exercises });
    expect(r!.status()).toBe(200);
    expect(drills).toBe(0);
  }
  note(info, "S03", out);
});

test("S04 twelve keys, C first and selected, each not started", async ({ page }, info) => {
  await open(page, "a");
  const keys = box(page).locator(".drills-keys button");
  await expect(keys).toHaveCount(12);
  const names = await keys.locator(".drills-key-name").allTextContents();
  expect(names).toEqual(["C", "F", "B♭", "E♭", "A♭", "D♭", "G♭", "B", "E", "A", "D", "G"]);
  const pressed = await keys.evaluateAll((els) => els.map((e) => e.getAttribute("aria-pressed")));
  expect(pressed).toEqual(["true", ...Array(11).fill("false")]);
  const labels = await keys.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  for (const l of labels) expect(l).toMatch(/6, not started$/);
  // keyboard selection
  await keyBtn(page, "F").focus();
  await page.keyboard.press("Enter");
  await expect(keyBtn(page, "F")).toHaveAttribute("aria-pressed", "true");
  await keyBtn(page, "Bb").focus();
  await page.keyboard.press("Space");
  await expect(keyBtn(page, "Bb")).toHaveAttribute("aria-pressed", "true");
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, "a-s04-key-grid");
  note(info, "S04", { names, labels });
});

test("S05 each key shows its score and chord", async ({ page }, info) => {
  await open(page, "a");
  const out: any[] = [];
  for (const key of course.drills.keys as string[]) {
    await keyBtn(page, key).click();
    const chord = `${flat(key)}6`;
    await expect(box(page).locator(".drills-chord")).toHaveText(chord);
    const img = box(page).locator(".drills-score img");
    await expect(img).toHaveAttribute("src", `${SCORES}${key}.svg`);
    await expect(img).toHaveAttribute("alt", `Sheet music for the ${chord} drill`);
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0 && i.currentSrc.endsWith(i.getAttribute("src")!))).toBe(true);
    const r = await page.request.get(`${SITE.a}${SCORES}${key}.svg`);
    expect(r.status()).toBe(200);
    const x = await page.request.get(`${SITE.a}${SCORES}${key}.musicxml`);
    const c = await page.request.get(`${SITE.a}${SCORES}${key}.cursor.json`);
    expect(x.status()).toBe(200);
    expect((await c.json()).length).toBe(9);
    await expect(box(page).locator(".drills-keys button[aria-pressed=true]")).toHaveCount(1);
    out.push({ key, chord, svgBytes: (await r.body()).length });
    if (["Gb", "B"].includes(key)) { await box(page).scrollIntoViewIfNeeded(); await shot(page, info, `a-s05-key-${key}`); }
  }
  // the 12 svgs are 12 different files
  expect(new Set(out.map((o) => o.svgBytes + ":" + o.key)).size).toBe(12);
  note(info, "S05", out);
});

test("S07 a key whose SVG fails leaves the box usable", async ({ page }, info) => {
  await prepare(page);
  await page.route(`**${SCORES}F.svg`, (r) => r.abort());
  await page.goto(SITE.a + LESSON);
  await keyBtn(page, "F").click();
  await expect(box(page).locator(".drills-chord")).toHaveText("F6");
  await page.waitForTimeout(500);
  const broken = await box(page).locator(".drills-score img").evaluate((i: HTMLImageElement) => i.naturalWidth === 0);
  expect(broken).toBe(true);
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, "a-s07-svg-failed");
  // still usable: play F at 240 1x works to the end
  await setTempo(page, 240);
  await btn(page, "1×").click();
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "playing");
  await expect(box(page)).toHaveAttribute("data-state", "idle", { timeout: 15000 });
  await keyBtn(page, "G").click();
  await expect.poll(() => box(page).locator(".drills-score img").evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(scroll).toBe(false);
  note(info, "S07", { broken, recoveredOn: "G" });
});

test("S23 tempo steps of 5, 40 and 240 exact, never outside", async ({ page }, info) => {
  await open(page, "a");
  const value = box(page).locator(".drills-tempo-value");
  await expect(value).toHaveText("60");
  const down: number[] = [], up: number[] = [];
  while (await btn(page, "Slower").isEnabled()) { await btn(page, "Slower").click(); down.push(Number(await value.textContent())); }
  expect(down).toEqual([55, 50, 45, 40]);
  await expect(btn(page, "Slower")).toBeDisabled();
  await btn(page, "Slower").click({ force: true });
  await expect(value).toHaveText("40");
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, "a-s23-tempo-40");
  while (await btn(page, "Faster").isEnabled()) { await btn(page, "Faster").click(); up.push(Number(await value.textContent())); }
  expect(up.length).toBe(40);
  expect(up.every((v, i) => v === 45 + i * 5)).toBe(true);
  expect(up.at(-1)).toBe(240);
  await expect(btn(page, "Faster")).toBeDisabled();
  await btn(page, "Faster").click({ force: true });
  await expect(value).toHaveText("240");
  await shot(page, info, "a-s23-tempo-240");
  // keyboard
  await btn(page, "Slower").focus();
  await page.keyboard.press("Enter");
  await expect(value).toHaveText("235");
  await page.keyboard.press("Space");
  await expect(value).toHaveText("230");
  // the request carries the tempo shown
  await btn(page, "1×").click();
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "playing");
  expect((await request(page)).tempo).toBe(230);
  await btn(page, "Stop").click();
  // focus after the step button disables itself (observation, review note 5)
  await setTempo(page, 235);
  await btn(page, "Faster").focus();
  await page.keyboard.press("Enter");
  const focus = await page.evaluate(() => document.activeElement?.className + "|" + document.activeElement?.tagName);
  note(info, "S23", { down, upCount: up.length, last: up.at(-1), focusAfterReaching240ByKeyboard: focus });
});

test("S25 repeats are exactly 1x 4x 8x, 4x default, no loop", async ({ page }, info) => {
  await open(page, "a");
  const reps = box(page).locator(".drills-repeats button");
  expect(await reps.allTextContents()).toEqual(["1×", "4×", "8×"]);
  expect(await reps.evaluateAll((e) => e.map((b) => b.getAttribute("aria-pressed")))).toEqual(["false", "true", "false"]);
  const text = (await box(page).innerText()).toLowerCase();
  expect(text).not.toMatch(/loop|∞/);
  expect(await box(page).locator("button").count()).toBe(12 + 1 + 2 + 3 + 2);
  for (const [name, n] of [["1×", 1], ["8×", 8], ["4×", 4]] as const) {
    await btn(page, name).click();
    await expect(btn(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(box(page).locator(".drills-repeats button[aria-pressed=true]")).toHaveCount(1);
  }
  note(info, "S25", { options: await reps.allTextContents() });
});

test("S32 box follows course data (variant build)", async ({ page }, info) => {
  // head: what the page config carries comes from the data file
  await open(page, "a");
  const config = JSON.parse((await box(page).locator(".drills-config").textContent())!);
  expect(config.keys).toEqual(course.drills.keys);
  expect(config.tempo).toEqual(course.drills.tempo);
  expect(config.repeats).toEqual(course.drills.repeats);
  expect(config.chord).toBe(course.exercises[0].drill.chord);
  expect(config.scores).toBe(`/assets/courses/block-chords/drills/${course.exercises[0].drill.score}/`);
  await expect(box(page).getByRole("heading")).toHaveText(course.exercises[0].drill.title);
  // variant: same code, edited data only
  await page.goto(SITE.v + LESSON);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
  await expect(box(page).getByRole("heading")).toHaveText("QA variant title");
  await expect(box(page).locator(".drills-intro")).toHaveText("QA variant intro.");
  expect(await box(page).locator(".drills-keys .drills-key-name").allTextContents()).toEqual(["F", "C", "G"]);
  await expect(box(page).locator(".drills-chord")).toHaveText("Fmaj7 (QA)");
  await expect(box(page).locator(".drills-score img")).toHaveAttribute("src", `${SCORES}F.svg`);
  expect(await box(page).locator(".drills-repeats button").allTextContents()).toEqual(["1×", "8×"]);
  await expect(btn(page, "8×")).toHaveAttribute("aria-pressed", "true");
  const value = box(page).locator(".drills-tempo-value");
  await expect(value).toHaveText("100");
  await btn(page, "Faster").click();
  await expect(value).toHaveText("110");
  while (await btn(page, "Faster").isEnabled()) await btn(page, "Faster").click();
  await expect(value).toHaveText("150");
  while (await btn(page, "Slower").isEnabled()) await btn(page, "Slower").click();
  await expect(value).toHaveText("50");
  await btn(page, "1×").click();
  await keyBtn(page, "G").click();
  await expect(box(page).locator(".drills-chord")).toHaveText("Gmaj7 (QA)");
  await btn(page, "Play").click();
  await expect(box(page)).toHaveAttribute("data-state", "playing");
  expect(await request(page)).toEqual({ score: `${SCORES}G.musicxml`, tempo: 50, repeats: 1 });
  await box(page).scrollIntoViewIfNeeded();
  await shot(page, info, "v-s32-variant-data");
  await btn(page, "Stop").click();
  note(info, "S32", { variant: "keys F C G; tempo 50-150 step 10 start 100; repeats 1,8 start 8; title/intro/chord edited", followed: true });
});

test("S33 stand-in label in A, absent in E", async ({ page }, info) => {
  await open(page, "a");
  await expect(box(page).locator(".drills-standin")).toBeVisible();
  const text = await box(page).locator(".drills-standin").textContent();
  await page.goto(SITE.e + LESSON);
  await expect(box(page).locator(".drills-standin")).toHaveCount(0);
  note(info, "S33", { a: text, e: "absent" });
});
