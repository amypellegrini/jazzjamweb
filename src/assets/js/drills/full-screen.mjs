// Full screen for a Drills box (amypellegrini/jazzjamweb#148): the same box, laid over the whole
// screen and back. Nothing in it is rebuilt or reset, so a run goes on through both.
//
// The styles do the work (.drills[data-full-screen] in drills.css): the box covers the page's
// viewport. Where the browser has a full screen of its own, it is asked for too, which takes the
// browser's bars away. iPhone browsers have none for a page's elements, and any browser may refuse.
//
// `resized` is called each time the box has taken its new size, open or closed.

export function initFullScreen(box, button, resized) {
  let open = false;
  let top = 0; // where the box was in the viewport, to put it back there
  let width = 0; // how wide the page was then: another width on closing means the device was turned
  let behind = []; // what was made inert: the rest of the page

  const show = (on) => {
    open = on;
    box.toggleAttribute("data-full-screen", on);
    document.documentElement.classList.toggle("drills-full-screen-open", on);
    button.setAttribute("aria-label", on ? "Close full screen" : "Full screen");
  };

  const enter = () => {
    top = box.getBoundingClientRect().top;
    width = document.documentElement.clientWidth;
    // The lesson is covered, so neither the keyboard nor a screen reader may wander into it.
    for (let el = box; el !== document.body; el = el.parentElement)
      for (const sibling of el.parentElement.children)
        if (sibling !== el && !sibling.inert) {
          sibling.inert = true;
          behind.push(sibling);
        }
    show(true);
    box.scrollTop = 0;
    resized();
    box
      .requestFullscreen?.()
      .then(() => (open ? resized() : document.exitFullscreen())) // or closed before the browser got there
      .catch(() => {}); // refused: the box covers the page all the same
  };

  const leave = () => {
    if (!open) return;
    show(false);
    for (const el of behind) el.inert = false;
    behind = [];
    // On a turned screen the old place may be past the bottom edge, so the box goes to the top. The
    // height alone says nothing: a phone browser's address bar changes it as it comes and goes.
    const turned = document.documentElement.clientWidth !== width;
    window.scrollBy({ top: box.getBoundingClientRect().top - (turned ? 0 : top), behavior: "instant" });
    resized();
  };

  // The browser's full screen ends first, so the page has its own size again when the box returns.
  const close = () => {
    if (document.fullscreenElement === box) document.exitFullscreen().catch(leave);
    else leave();
  };

  button.addEventListener("click", () => (open ? close() : enter()));
  document.addEventListener("keydown", (event) => {
    if (open && event.key === "Escape") close();
  });
  // Also how the browser's own way out arrives: Escape, or Back on Android.
  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement !== box) leave();
  });
}
