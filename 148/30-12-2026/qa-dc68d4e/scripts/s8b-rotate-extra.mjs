// S8 extras: turned during a run; a long exercise (16) and the last one (28), both directions.
import { launch, newPage, open, enter, leave, name, save, box, button, turn, placeBox, waitFor, shot } from "./lib.mjs";
const browser = await launch();
const rows = [];
const after = (page) =>
  box(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const b = el.querySelector(".drills-full-screen").getBoundingClientRect();
    const h = innerHeight;
    return { viewport: [innerWidth, h], top: Math.round(r.top * 10) / 10, showing: Math.round(Math.min(h, r.bottom) - Math.max(0, r.top)), boxHeight: Math.round(r.height),
      buttonInView: b.top >= 0 && b.bottom <= h, fullScreen: el.hasAttribute("data-full-screen"), inert: document.querySelectorAll("[inert]").length };
  });
const inView = (a, to) => a.viewport[0] === to.width && a.buttonInView && a.showing >= Math.min(a.viewport[1] / 2, a.boxHeight) && !a.fullScreen && a.inert === 0;
for (const native of [true, false]) {
  const from = { width: 375, height: 667 }, to = { width: 667, height: 375 };
  const row = { case: "turned-during-run", native };
  const page = await newPage(browser, { size: from, native });
  try {
    await open(page);
    await turn(page, from);
    await button(page, "Play").click();
    await waitFor(() => box(page).getAttribute("data-state").then((s) => s === "playing"), { what: "playing" });
    await placeBox(page, 333);
    await enter(page, { native });
    row.openedAt = page.pressedAt.top;
    await turn(page, to);
    row.stateOpen = await box(page).getAttribute("data-state");
    await leave(page);
    row.stateClosed = await box(page).getAttribute("data-state");
    row.after = await after(page);
    await button(page, "Stop").click();
    await waitFor(() => box(page).getAttribute("data-state").then((s) => s === "idle"), { what: "stopped" });
    row.ok = row.stateOpen === "playing" && row.stateClosed === "playing" && inView(row.after, to) && page.errors.length === 0;
  } catch (e) { row.error = String(e.message); row.ok = false; }
  rows.push(row); console.log(JSON.stringify(row));
  await page.context().close();
}
for (const url of ["/courses/block-chords/dominant-seventh-chromatic-passing-tones/", "/courses/block-chords/two-five-one-passing-tones-on-the-one-chord-descending/"])
  for (const [from, to] of [[{ width: 390, height: 844 }, { width: 844, height: 390 }], [{ width: 844, height: 390 }, { width: 390, height: 844 }]])
    for (const native of [true, false]) {
      const row = { case: "other-lesson", lesson: url.split("/")[3], from: name(from), to: name(to), native };
      const page = await newPage(browser, { size: from, native });
      try {
        await open(page, url);
        await turn(page, from);
        await placeBox(page, from.height / 2);
        await enter(page, { native });
        row.openedAt = page.pressedAt.top;
        await turn(page, to);
        await leave(page);
        row.after = await after(page);
        if (native && from.width === 390) await shot(page, `148-S8-ex${url.includes("dominant") ? 16 : 28}-${name(from)}-to-${name(to)}-closed.png`);
        row.ok = inView(row.after, to) && page.errors.length === 0;
      } catch (e) { row.error = String(e.message); row.ok = false; }
      rows.push(row); console.log(JSON.stringify(row));
      await page.context().close();
    }
save("s8b-rotate-extra.json", rows);
await browser.close();
console.log(`${rows.filter((r) => r.ok).length}/${rows.length} ok`);
