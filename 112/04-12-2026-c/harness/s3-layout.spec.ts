import { test, expect, type Page } from "@playwright/test";
import { S, SITE, LESSON, SCORES, box, btn, keyBtn, open, note, shot, setTempo, state, audio, clockPast, prepare } from "./h";

const gate = () => { let release!: () => void; const p = new Promise<void>((r) => (release = r)); return { p, release }; };

/** Everything measurable about the box's layout at the current viewport. */
const measure = (page: Page) =>
  box(page).evaluate((el) => {
    const vw = document.documentElement.clientWidth;
    const r = (e: Element) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left * 10) / 10, r: Math.round(b.right * 10) / 10, t: Math.round((b.top + scrollY) * 10) / 10, b: Math.round((b.bottom + scrollY) * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 }; };
    const q = (s: string) => el.querySelector(s)!;
    const buttons = [...el.querySelectorAll("button")].map((b) => ({ name: b.getAttribute("aria-label") || b.textContent!.trim(), ...r(b) }));
    const overlaps: string[] = [];
    for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) {
      const a = buttons[i], b = buttons[j];
      if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) overlaps.push(`${a.name} x ${b.name}`);
    }
    const controls = q(".drills-controls");
    const cs = getComputedStyle(controls);
    const transport = q(".drills-transport"), ts = getComputedStyle(transport);
    const inner = { l: r(transport).l + parseFloat(ts.paddingLeft) + parseFloat(ts.borderLeftWidth), r: r(transport).r - parseFloat(ts.paddingRight) - parseFloat(ts.borderRightWidth) };
    const rows = [q(".drills-play"), q(".drills-tempo"), q(".drills-repeats"), q(".drills-sound")].map((e) => ({ cls: e.className, ...r(e) }));
    const rowEnds = [[".drills-tempo", ".drills-step"], [".drills-repeats", "button"], [".drills-sound", "button"]].map(([row, sel]) => { const bs = [...q(row).querySelectorAll(sel)]; return { row, first: r(bs[0]).l, last: r(bs.at(-1)!).r, widths: bs.map((b) => r(b).w) }; });
    const keyTops = [...new Set([...el.querySelectorAll(".drills-keys button")].map((b) => r(b).t))];
    const track = r(q(".drills-progress-track")), progress = r(q(".drills-progress")), status = r(q(".drills-status")), text = r(q(".drills-status-text"));
    const img = r(q(".drills-score img"));
    return {
      vw, pageScrolls: document.documentElement.scrollWidth > vw || document.body.scrollWidth > vw, scrollWidth: document.documentElement.scrollWidth,
      box: r(el), buttons, overlaps, outside: buttons.filter((b) => b.l < -0.5 || b.r > vw + 0.5).map((b) => b.name), small: buttons.filter((b) => b.h < 24 || b.w < 24).map((b) => `${b.name} ${b.w}x${b.h}`),
      controlsDisplay: cs.display, inner, controls: r(controls), rows, rowEnds, keyRows: keyTops.length,
      track, progress, status, text, trackShare: Math.round((track.w / progress.w) * 1000) / 10, statusTextOverflows: text.r > status.r + 0.5 || q(".drills-status-text").scrollWidth > q(".drills-status").clientWidth + 1, statusOverTrack: text.l < track.r - 0.5 && text.w > 0,
      img, scoreInsideBox: img.l >= r(el).l && img.r <= r(el).r, keys: r(q(".drills-keys")), panel: r(q(".drills-panel")), transport: r(transport),
    };
  });

const tappable = (page: Page) =>
  box(page).evaluate((el) =>
    [...el.querySelectorAll("button")].filter((b) => { b.scrollIntoView({ block: "center" }); const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !(hit === b || b.contains(hit)); }).map((b) => b.getAttribute("aria-label") || b.textContent),
  );

const PHONE = [320, 360, 375, 390, 414, 430];

for (const width of PHONE)
  test(`S19 ${width}px usable without sideways scroll @webkit`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, "a");
    const m = await measure(page);
    expect(m.pageScrolls).toBe(false);
    expect(m.outside).toEqual([]); expect(m.overlaps).toEqual([]); expect(m.small).toEqual([]);
    expect(m.buttons.length).toBe(20);
    expect(await tappable(page)).toEqual([]);
    expect(m.scoreInsideBox).toBe(true);
    expect(m.keyRows).toBe(width <= 360 ? 3 : 2);
    // sideways scroll attempt changes nothing
    await page.evaluate(() => window.scrollTo(500, window.scrollY));
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    // use it: key, tempo, repeats, play, mute, stop — by tap position
    await keyBtn(page, "Eb").click();
    await expect(box(page).locator(".drills-chord")).toHaveText("E♭6");
    await setTempo(page, 240); await btn(page, "1×").click();
    await btn(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await clockPast(page, 2.6);
    await btn(page, "Piano").click();
    const a = await audio(page);
    expect(a.gains).toEqual([0, 1]); expect(a.state).toBe("running");
    const playing = await measure(page);
    expect(playing.pageScrolls).toBe(false); expect(playing.overlaps).toEqual([]); expect(playing.outside).toEqual([]);
    await box(page).locator(".drills-keys").scrollIntoViewIfNeeded();
    await box(page).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 8));
    await shot(page, info, `a-s19-${width}px-playing-top`);
    await box(page).locator(".drills-transport").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().bottom + scrollY - innerHeight + 8));
    await shot(page, info, `a-s19-${width}px-playing-transport`);
    await btn(page, "Stop").click();
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await box(page).screenshot({ path: `${S}/evidence/shots/112-a-s19-${width}px-box${info.project.name === "webkit" ? "-webkit" : ""}.png` });
    note(info, "S19", { width, keyRows: m.keyRows, scrollWidth: m.scrollWidth, buttons: m.buttons.length, minButton: Math.min(...m.buttons.map((b) => Math.min(b.w, b.h))), scoreWidth: m.img.w });
  });

for (const width of [320, 375, 430])
  test(`S36 ${width}px transport spans the box @webkit`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, "a");
    const m = await measure(page);
    expect(m.controlsDisplay).toBe("grid");
    const rowsFull = m.rows.map((row) => ({ cls: row.cls, leftGap: Math.round((row.l - m.inner.l) * 10) / 10, rightGap: Math.round((m.inner.r - row.r) * 10) / 10 }));
    for (const row of rowsFull) { expect(Math.abs(row.leftGap), row.cls).toBeLessThanOrEqual(1); expect(Math.abs(row.rightGap), row.cls).toBeLessThanOrEqual(1); }
    for (const e of m.rowEnds) {
      const row = m.rows.find((x) => x.cls.includes(e.row.slice(1)))!;
      expect(Math.abs(e.first - row.l)).toBeLessThanOrEqual(1); expect(Math.abs(e.last - row.r)).toBeLessThanOrEqual(1);
      expect(Math.max(...e.widths) - Math.min(...e.widths)).toBeLessThanOrEqual(1); // buttons share the row equally
    }
    expect(m.trackShare).toBeGreaterThan(50);
    // rows are stacked, one per control, in order
    const tops = m.rows.map((r) => r.t);
    expect([...tops].sort((a, b) => a - b)).toEqual(tops); expect(new Set(tops).size).toBe(4);
    note(info, "S36", { width, innerWidth: Math.round(m.inner.r - m.inner.l), rows: m.rows.map((r) => [r.cls.split(" ")[0], r.w]), rowsFull, trackShare: m.trackShare });
  });

test("S37 nothing moves between states at 375 px (and 320 px for the longest status)", async ({ page }, info) => {
  test.setTimeout(180_000);
  const out: any = {};
  for (const width of [375, 320]) {
    const g = gate(); let n = 0;
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.setViewportSize({ width, height: 800 });
    await page.route(`**${SCORES}C.musicxml`, async (route) => { if (++n === 1) await g.p; await route.continue(); });
    await open(page, "a");
    await setTempo(page, 240); await btn(page, "8×").click();
    const pick = (m: any) => ({ keys: m.keys, panel: m.panel, img: m.img, transport: m.transport, rows: m.rows.map((r: any) => ({ ...r, cls: r.cls.split(" ")[0] })), track: m.track, progress: m.progress, status: m.status, box: m.box, buttons: m.buttons.map((b: any) => [b.l, b.t, b.w, b.h]) });
    const states: Record<string, any> = {};
    const snap = async (name: string) => { const m = await measure(page); states[name] = pick(m); expect(m.pageScrolls, name).toBe(false); if (name !== "preparing") expect(m.statusTextOverflows, `${name} status overflows`).toBe(false); return m; };
    await snap("idle");
    await btn(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "loading");
    await snap("preparing");
    // while preparing, the words are for screen readers only and the spinner is what shows
    const prep = await box(page).evaluate((el) => { const t = el.querySelector(".drills-status-text")!, sp = el.querySelector(".drills-spinner")!, st = getComputedStyle(t), ss = getComputedStyle(sp), r = t.getBoundingClientRect(), sr = sp.getBoundingClientRect(), slot = el.querySelector(".drills-status")!.getBoundingClientRect(); return { text: t.textContent, textBox: [r.width, r.height], clip: st.clip + "|" + st.clipPath + "|" + st.position + "|" + st.overflow, spinner: [ss.display, ss.visibility, sr.width, sr.height], spinnerInsideSlot: sr.left >= slot.left - 0.5 && sr.right <= slot.right + 0.5 }; });
    out[`preparing${width}`] = prep;
    expect(prep.text).toBe("Preparing the audio…"); expect(prep.textBox[0]).toBeLessThanOrEqual(1); expect(prep.spinner[2]).toBeGreaterThan(8); expect(prep.spinner[0]).not.toBe("none"); expect(prep.spinnerInsideSlot).toBe(true);
    await box(page).locator(".drills-transport").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().bottom + scrollY - innerHeight + 8));
    await shot(page, info, `a-s37-${width}px-preparing`);
    g.release();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await clockPast(page, 0.5);
    await expect(box(page).locator(".drills-status-text")).toHaveText("Count-in");
    await snap("count-in");
    await clockPast(page, 2.5);
    await snap("playing");
    await btn(page, "Piano").click();
    await snap("piano muted");
    await btn(page, "Backing").click();
    await snap("both muted");
    await shot(page, info, `a-s37-${width}px-both-muted`);
    await btn(page, "Piano").click(); await btn(page, "Backing").click();
    await clockPast(page, 23.3, 60000);
    await expect(box(page).locator(".drills-status-text")).toHaveText("Repeat 8 of 8");
    const last = await snap("Repeat 8 of 8");
    out[`statusSlot${width}`] = { slotWidth: last.status.w, textWidth: last.text.w, spare: Math.round((last.status.r - last.text.r) * 10) / 10, overTrack: last.statusOverTrack };
    expect(last.statusOverTrack).toBe(false);
    await shot(page, info, `a-s37-${width}px-repeat-8-of-8`);
    await btn(page, "Stop").click();
    await snap("after Stop");
    const base = JSON.stringify(states.idle);
    const moved = Object.entries(states).filter(([, v]) => JSON.stringify(v) !== base).map(([k]) => k);
    out[`moved${width}`] = moved;
    out[`states${width}`] = Object.keys(states);
    expect(moved).toEqual([]);
  }
  note(info, "S37", out);
});

for (const width of [600, 639, 640, 641, 700])
  test(`S38 ${width}px around the breakpoint @webkit`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, "a");
    const m = await measure(page);
    expect(m.pageScrolls).toBe(false); expect(m.outside).toEqual([]); expect(m.overlaps).toEqual([]); expect(m.small).toEqual([]);
    expect(await tappable(page)).toEqual([]);
    const phone = width <= 640;
    expect(m.controlsDisplay).toBe(phone ? "grid" : "flex");
    const [play, tempo] = m.rows;
    if (phone) { expect(tempo.t).toBeGreaterThanOrEqual(play.b - 0.5); expect(Math.abs(play.w - (m.inner.r - m.inner.l))).toBeLessThanOrEqual(1); }
    else { expect(tempo.l).toBeGreaterThanOrEqual(play.r - 0.5); expect(Math.abs(tempo.b - play.b)).toBeLessThanOrEqual(1); }
    expect(m.keyRows).toBe(phone ? 2 : 1);
    await setTempo(page, 240); await btn(page, "1×").click();
    await btn(page, "Play").click();
    await expect(box(page)).toHaveAttribute("data-state", "playing");
    await clockPast(page, 2.4);
    const p = await measure(page);
    expect(p.pageScrolls).toBe(false); expect(p.overlaps).toEqual([]); expect(p.statusTextOverflows).toBe(false);
    await box(page).screenshot({ path: `${S}/evidence/shots/112-a-s38-${width}px-box${info.project.name === "webkit" ? "-webkit" : ""}.png` });
    await btn(page, "Stop").click();
    note(info, "S38", { width, layout: phone ? "phone rows" : "desktop row", playWidth: play.w, keyRows: m.keyRows, trackShare: m.trackShare, scrollWidth: m.scrollWidth });
  });
