import { test, expect, type Page } from "@playwright/test";

// The RevenueCat Web checkout is drawn inside the page that opens it, in a <div> the SDK
// appends to <body>, with no shadow root around it: any site rule written against a bare
// element reaches its markup. On 18-12-2026 the course pages' `footer { … }` rule did just
// that on /account/ (amypellegrini/jazzjamweb#98): the checkout's own
// <footer class="rcb-modal-footer">, which holds its Continue button, took the site footer's
// dark background, full window width and negative margins, and covered the order summary.
//
// No test can open the real checkout (it needs RevenueCat and Paddle), so this draws the
// elements the SDK's checkout is made of, under the class names it gives them, at the end of
// <body> where the SDK puts them, and expects each to be styled exactly as it is on a page
// with no site styles at all. Only the container is given a style, the position the SDK's own
// has: a font or colour set here would hide what the checkout inherits from the page.
const CHECKOUT_MARKUP = `
  <div class="rcb-ui-root" data-checkout-probe>
    <div class="rcb-ui-container fullscreen" style="position: fixed; inset: 0;">
      <section class="rcb-modal-section" data-probe="section">
        <h1 data-probe="h1">Checkout</h1>
        <h2 data-probe="h2">Order summary</h2>
        <h3 data-probe="h3">Payment</h3>
        <p data-probe="p">Subtotal</p>
        <hr data-probe="hr" />
        <a href="#" data-probe="a">Terms</a>
      </section>
      <form data-probe="form">
        <label data-probe="label">Email <input type="email" data-probe="input" /></label>
      </form>
      <footer class="rcb-modal-footer" data-probe="footer">
        <button type="button" data-probe="button">Continue</button>
        <a href="#" data-probe="footer-a">Privacy</a>
      </footer>
    </div>
  </div>`;

const PROPERTIES = [
  "display",
  "position",
  "width",
  "backgroundColor",
  "marginTop",
  "marginRight",
  "marginBottom",
  "marginLeft",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderTopStyle",
  "textAlign",
  "textTransform",
  "textDecorationLine",
  "letterSpacing",
  "color",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "lineHeight",
  "cursor",
];

type Styles = Record<string, Record<string, string>>;

async function checkoutStyles(page: Page): Promise<Styles> {
  return page.evaluate(
    ({ markup, properties }) => {
      document.body.insertAdjacentHTML("beforeend", markup);
      const styles: Record<string, Record<string, string>> = {};
      for (const element of document.querySelectorAll("[data-checkout-probe] [data-probe]")) {
        const computed = getComputedStyle(element);
        styles[element.getAttribute("data-probe")!] = Object.fromEntries(
          properties.map((name) => [name, computed[name as keyof CSSStyleDeclaration] as string]),
        );
      }
      document.querySelector("[data-checkout-probe]")!.remove();
      return styles;
    },
    { markup: CHECKOUT_MARKUP, properties: PROPERTIES },
  );
}

test.describe("Site styles stay out of the checkout", () => {
  for (const [name, path] of [
    ["the buy page, where the checkout opens", "/courses/block-chords/buy/"],
    ["the account page, where the leak was found", "/account/"],
  ]) {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 375, height: 812 },
    ]) {
      test(`on ${name}, at ${viewport.width}px wide`, async ({ page, context }) => {
        await page.setViewportSize(viewport);
        const bare = await context.newPage();
        await bare.setViewportSize(viewport);
        await bare.setContent("<!doctype html><html><head></head><body></body></html>");
        const unstyled = await checkoutStyles(bare);
        // The probe measures something: a bare page gives the checkout's footer no background.
        expect(unstyled.footer.backgroundColor).toBe("rgba(0, 0, 0, 0)");

        await page.goto(path);
        expect(await checkoutStyles(page)).toEqual(unstyled);
      });
    }
  }
});
