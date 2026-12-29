import { test, expect, type Page } from "@playwright/test";

// Press and hold on the Drills tempo stepper (amypellegrini/jazzjamweb#149): a held − or + keeps
// stepping by 5, faster the longer it is held, and stops at 40 and 240.
const LESSON = "/courses/block-chords/building-block-chords/";

const box = (page: Page) => page.locator("article section.drills");
const value = (page: Page) => box(page).locator(".drills-tempo-value");
const button = (page: Page, name: string) => box(page).getByRole("button", { name, exact: true });
const tempo = async (page: Page) => Number(await value(page).textContent());

/** Opens the lesson with the page's timers stopped, so a test says how long a button is held. */
async function open(page: Page) {
  await page.clock.install({ time: 0 });
  await page.goto(LESSON);
  await expect(box(page)).toHaveAttribute("data-state", "idle");
  await page.clock.pauseAt(600_000);
}

/** Puts the mouse down on a button and leaves it there. */
async function press(page: Page, name: string) {
  await button(page, name).hover();
  await page.mouse.down();
}

test.describe("Holding the Drills tempo stepper", () => {
  test("keeps stepping by 5 until the button is released", async ({ page }) => {
    await open(page);
    await press(page, "Faster");
    const seen = new Set<number>();
    for (let ms = 0; ms < 1200; ms += 20) {
      await page.clock.runFor(20);
      seen.add(await tempo(page));
    }
    const steps = [...seen];
    expect(steps.length).toBeGreaterThan(4);
    expect(steps).toEqual(steps.map((_, i) => 60 + 5 * i));
    // The release adds no step of its own, and nothing moves after it.
    await page.mouse.up();
    await page.clock.runFor(3000);
    await expect(value(page)).toHaveText(String(steps.at(-1)));
    await press(page, "Slower");
    await page.clock.runFor(700);
    await page.mouse.up();
    expect(await tempo(page)).toBeLessThan(steps.at(-1)! - 5);
  });

  test("stops at 240 and at 40, and both buttons work again after", async ({ page }) => {
    await open(page);
    for (const [name, end, other, back] of [
      ["Faster", "240", "Slower", "235"],
      ["Slower", "40", "Faster", "45"],
    ]) {
      await press(page, name);
      await page.clock.runFor(10_000);
      await expect(value(page)).toHaveText(end);
      await expect(button(page, name)).toBeDisabled();
      await page.mouse.up();
      await page.clock.runFor(1000);
      await expect(value(page)).toHaveText(end);
      await button(page, other).click();
      await expect(value(page)).toHaveText(back);
      await button(page, name).click();
      await expect(value(page)).toHaveText(end);
    }
  });

  test("steps faster the longer it is held", async ({ page }) => {
    await open(page);
    await press(page, "Faster");
    await page.clock.runFor(1000);
    const first = await tempo(page);
    await page.clock.runFor(1000);
    const second = await tempo(page);
    await page.mouse.up();
    expect(second).toBeLessThan(240);
    expect(second - first).toBeGreaterThan(first - 60);
  });

  test("still moves one step for a short click, and for the keyboard, right after a hold too", async ({ page }) => {
    await open(page);
    await press(page, "Faster");
    await page.clock.runFor(200);
    await page.mouse.up();
    await page.clock.runFor(3000);
    await expect(value(page)).toHaveText("65");
    await press(page, "Faster");
    await page.clock.runFor(800);
    await page.mouse.up();
    const held = await tempo(page);
    expect(held).toBeGreaterThan(70);
    await button(page, "Faster").press("Enter");
    await expect(value(page)).toHaveText(String(held + 5));
    await button(page, "Faster").press("Space");
    await expect(value(page)).toHaveText(String(held + 10));
    await button(page, "Faster").click();
    await expect(value(page)).toHaveText(String(held + 15));
  });

  test("ends the hold when the button is released elsewhere, or the window loses focus", async ({ page }) => {
    await open(page);
    await press(page, "Faster");
    await page.clock.runFor(700);
    await page.mouse.move(2, 2);
    await page.mouse.up();
    const released = await tempo(page);
    await page.clock.runFor(2000);
    await expect(value(page)).toHaveText(String(released));
    await press(page, "Faster");
    await page.clock.runFor(700);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    const blurred = await tempo(page);
    expect(blurred).toBeGreaterThan(released);
    await page.clock.runFor(2000);
    await expect(value(page)).toHaveText(String(blurred));
    await page.mouse.up();
  });

  test("does nothing with the right mouse button", async ({ page }) => {
    await open(page);
    await button(page, "Faster").hover();
    await page.mouse.down({ button: "right" });
    await page.clock.runFor(2000);
    await expect(value(page)).toHaveText("60");
    await page.mouse.up({ button: "right" });
  });

  test("locks the tempo when a drill starts under a held button", async ({ page }) => {
    await open(page);
    await press(page, "Faster");
    await page.clock.runFor(700);
    await button(page, "Play").press("Enter");
    const locked = await tempo(page);
    await page.clock.runFor(2000);
    await expect(value(page)).toHaveText(String(locked));
    await page.mouse.up();
  });
});

test.describe("Holding the Drills tempo stepper with a finger", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("repeats until the finger lifts, with no text selected and no menu", async ({ page }) => {
    await page.goto(LESSON);
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await button(page, "Faster").scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const seen = ((window as any).seen = { menus: 0, cancelled: 0 });
      window.addEventListener("contextmenu", (event) => event.defaultPrevented || seen.menus++);
      window.addEventListener("pointercancel", () => seen.cancelled++);
    });
    const at = (await button(page, "Faster").boundingBox())!;
    const finger = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await touch("touchStart", [finger]);
    await page.waitForTimeout(900);
    const early = await tempo(page);
    expect(early).toBeGreaterThan(65);
    // A thumb drifts as it holds: that must not turn into a scroll that takes the press away.
    for (let i = 1; i <= 6; i++) await touch("touchMove", [{ x: finger.x, y: finger.y - 8 * i }]);
    await page.waitForTimeout(400);
    expect(await tempo(page)).toBeGreaterThan(early);
    await touch("touchEnd", []);
    const lifted = await tempo(page);
    await page.waitForTimeout(500);
    await expect(value(page)).toHaveText(String(lifted));
    expect(await page.evaluate(() => (window as any).seen)).toEqual({ menus: 0, cancelled: 0 });
    expect(await page.evaluate(() => String(getSelection()))).toBe("");
    // A tap still moves one step.
    await button(page, "Slower").tap();
    await expect(value(page)).toHaveText(String(lifted - 5));
  });

  test("lets no part of the stepper be selected or open a menu while it is pressed", async ({ page }) => {
    await page.goto(LESSON);
    await expect(box(page)).toHaveAttribute("data-state", "idle");
    await expect(box(page).locator(".drills-tempo-value")).toHaveCSS("user-select", "none");
    for (const name of ["Slower", "Faster"]) {
      await expect(button(page, name)).toHaveCSS("user-select", "none");
      const prevented = await button(page, name).evaluate((el) => {
        const menu = () => !el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
        const pointer = { bubbles: true, isPrimary: true, pointerId: 7, pointerType: "touch" };
        el.dispatchEvent(new PointerEvent("pointerdown", pointer));
        const pressed = menu();
        el.dispatchEvent(new PointerEvent("pointerup", pointer));
        return { pressed, after: menu() };
      });
      // Only the press is kept from the menu: a right click still opens it.
      expect(prevented).toEqual({ pressed: true, after: false });
    }
  });

  // Held to the end of the range, the button is disabled and the hold is over, but the finger is
  // still there: its long press comes later, or on some platforms only as it lifts.
  for (const [name, away, from, end] of [
    ["Faster", "Slower", "235", "240"],
    ["Slower", "Faster", "45", "40"],
  ]) {
    test(`keeps the menu away while a finger rests on ${name} at ${end}`, async ({ page }) => {
      await open(page);
      await press(page, name);
      await page.clock.runFor(10_000);
      await page.mouse.up();
      await button(page, away).click();
      await expect(value(page)).toHaveText(from);
      const pointer = (type: string) =>
        button(page, name).dispatchEvent(type, { isPrimary: true, pointerId: 7, pointerType: "touch" });
      const menuBlocked = (init: object = {}) =>
        button(page, name).evaluate(
          (el, init) => !el.dispatchEvent(new PointerEvent("contextmenu", { bubbles: true, cancelable: true, ...init })),
          init,
        );
      await pointer("pointerdown");
      await page.clock.runFor(1000);
      await expect(value(page)).toHaveText(end);
      await expect(button(page, name)).toBeDisabled();
      expect(await menuBlocked()).toBe(true);
      await pointer("pointerup");
      // The finger's own menu can come just after it lifts; a right click still opens one.
      expect(await menuBlocked({ pointerType: "touch" })).toBe(true);
      expect(await menuBlocked({ pointerType: "mouse" })).toBe(false);
    });

    test(`opens no menu for a real long press on ${name} from ${from}`, async ({ page }) => {
      await page.goto(LESSON);
      await expect(box(page)).toHaveAttribute("data-state", "idle");
      while ((await value(page).textContent()) !== from) await button(page, name).click();
      await button(page, name).scrollIntoViewIfNeeded();
      await page.evaluate(() => {
        const seen = ((window as any).seen = { opened: 0, blocked: 0 });
        window.addEventListener("contextmenu", (event) => seen[event.defaultPrevented ? "blocked" : "opened"]++);
      });
      const at = (await button(page, name).boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      // DevTools' own phone emulation: unlike bare touch events, its long press asks for a menu.
      await cdp.send("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" });
      // Not awaited: DevTools answers for the press only once it is over.
      const finger = (type: "mousePressed" | "mouseReleased", buttons: number) =>
        void cdp.send("Input.dispatchMouseEvent", {
          type,
          x: Math.round(at.x + at.width / 2),
          y: Math.round(at.y + at.height / 2),
          button: "left",
          buttons,
          clickCount: 1,
        }).catch(() => {});
      finger("mousePressed", 1);
      await expect(value(page)).toHaveText(end);
      await page.waitForTimeout(1500);
      finger("mouseReleased", 0);
      // The long press did ask for a menu, or this would prove nothing.
      await expect.poll(() => page.evaluate(() => (window as any).seen)).toEqual({ opened: 0, blocked: 1 });
      expect(await page.evaluate(() => String(getSelection()))).toBe("");
    });
  }
});
