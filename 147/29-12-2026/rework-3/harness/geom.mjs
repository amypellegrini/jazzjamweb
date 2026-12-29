// Shared: the line's and dots' geometry, computed styles, clipping, hit tests, overlaps. Page coordinates.
export const geom = (p, sel) => p.evaluate((SEL) => {
  const el = document.querySelector(SEL), px = (n) => Math.round(n * 100) / 100;
  const R = (t) => { const r = t.getBoundingClientRect(); return { left: px(r.left), right: px(r.right), top: px(r.top), bottom: px(r.bottom), width: px(r.width), height: px(r.height) }; };
  const radii = (cs) => [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius];
  const panelEl = el.querySelector(".drills-panel"), track = el.querySelector(".drills-count-in"), fill = el.querySelector(".drills-count-in-fill");
  const pcs = getComputedStyle(panelEl), tcs = getComputedStyle(track), fcs = getComputedStyle(fill);
  const interactive = [...document.querySelectorAll("a[href], button, input, select, textarea, summary, [tabindex], [role=button], audio, video")].filter((e) => e.getClientRects().length && e.checkVisibility()); // rendered ones only: a collapsed section keeps stale boxes
  const clipping = [], notCutting = []; for (let a = track; a; a = a.parentElement) { const c = getComputedStyle(a); if (c.overflowX !== "visible" || c.overflowY !== "visible" || c.clipPath !== "none" || (c.contain && c.contain !== "none") || c.maskImage !== "none") { const q = a === document.documentElement ? { left: 0, right: document.documentElement.clientWidth, top: -1e9, bottom: 1e9 } : a.getBoundingClientRect(); const cut = [track, ...track.querySelectorAll(".drills-count-in-stop")].some((d) => { const r = d.getBoundingClientRect(); return r.left < q.left - 0.01 || r.right > q.right + 0.01 || r.top < q.top - 0.01 || r.bottom > q.bottom + 0.01; }); (cut ? clipping : notCutting).push({ el: a.tagName.toLowerCase() + (a.className ? "." + String(a.className).split(" ")[0] : ""), overflowX: c.overflowX, overflowY: c.overflowY, clipPath: c.clipPath, contain: c.contain, rect: R(a) }); } }
  const dots = [...track.querySelectorAll(".drills-count-in-stop")].map((d) => { const r = d.getBoundingClientRect(), c = getComputedStyle(d);
    const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 1, r.top + r.height / 2], [r.right - 1, r.top + r.height / 2], [r.left + r.width / 2, r.top + 1], [r.left + r.width / 2, r.bottom - 1]];
    const hits = pts.map(([x, y]) => document.elementFromPoint(x, y) === d);
    const under = [...new Set(pts.flatMap(([x, y]) => document.elementsFromPoint(x, y).filter((e) => e !== d).map((e) => e.tagName.toLowerCase() + (e.className ? "." + String(e.className).split(" ")[0] : ""))))];
    const over = interactive.filter((e) => { const q = e.getBoundingClientRect(); return q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top; }).map((e) => e.tagName.toLowerCase() + "." + String(e.className).split(" ")[0] + ":" + (e.textContent || "").trim().slice(0, 20));
    return { rect: R(d), cx: px(r.left + r.width / 2), cy: px(r.top + r.height / 2), cssW: c.width, cssH: c.height, radius: radii(c), border: c.borderTopWidth + " " + c.borderTopColor, bg: c.backgroundColor, passed: d.hasAttribute("data-passed"), left: d.style.left, hits, under, overlapsInteractive: over, inViewport: r.left >= 0 && r.right <= document.documentElement.clientWidth }; });
  const before = window.scrollX; window.scrollTo(5000, window.scrollY); const scrolledX = window.scrollX; window.scrollTo(before, window.scrollY);
  return { viewport: document.documentElement.clientWidth,
    box: R(el), boxPadding: getComputedStyle(el).paddingLeft, boxOverflow: getComputedStyle(el).overflow,
    panel: R(panelEl), panelRadius: radii(pcs), panelBg: pcs.backgroundColor, panelOverflow: pcs.overflow, panelPaddingTop: pcs.paddingTop, panelBorder: pcs.borderTopWidth,
    track: R(track), trackCssHeight: tcs.height, trackRadius: radii(tcs), trackBg: tcs.backgroundColor, trackOverflow: tcs.overflow, trackTransform: tcs.transform,
    fill: R(fill), fillCssHeight: fcs.height, fillRadius: radii(fcs), fillBg: fcs.backgroundColor, fillWidthStyle: fill.style.width,
    dots, clipping, notCutting: notCutting.map((x) => x.el + " overflow-x " + x.overflowX), docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, bodyOverflow: document.body.scrollWidth - document.documentElement.clientWidth, canScrollSideways: scrolledX,
    head: R(el.querySelector(".drills-panel-head")), chord: R(el.querySelector(".drills-chord")), score: R(el.querySelector(".drills-score")) };
}, sel);
// Pixel colours of a screenshot at given CSS points (relative to the clip's origin), read on a canvas.
export async function pixels(browser, pngBuffer, scale, points) {
  const pg = await browser.newPage();
  const out = await pg.evaluate(async ([b64, scale, points]) => { const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    return points.map(([x, y]) => [...g.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data].slice(0, 3).join(",")); }, [pngBuffer.toString("base64"), scale, points]);
  await pg.close(); return out;
}

// For each device-pixel row of a capture: the columns (device px) where the given colour starts and ends.
export async function rowSpans(browser, pngBuffer, color) {
  const pg = await browser.newPage();
  const out = await pg.evaluate(async ([b64, color]) => { const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, rows = [];
    for (let y = 0; y < c.height; y++) { let first = -1, last = -1; for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4; if (d[i] + "," + d[i + 1] + "," + d[i + 2] === color) { if (first < 0) first = x; last = x; } } rows.push([first, last]); }
    return { w: c.width, h: c.height, rows }; }, [pngBuffer.toString("base64"), color]);
  await pg.close(); return out;
}
