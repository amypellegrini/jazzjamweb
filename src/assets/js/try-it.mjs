// The "Try it" prompts of a course page: each button leads to a control on the same page, opening
// the box it is in, bringing it into view, focusing it and outlining it for a moment. It never
// presses the control: that is for the student to do.
//
//   <button type="button" data-try="<selector>[, <fallback selector>…]">
//
// The first selector whose control is showing is the one it leads to.

const OUTLINED_MS = 2500;
let clear = () => {};

const find = (selectors) => {
  for (const selector of selectors.split(",")) {
    const control = document.querySelector(selector);
    if (control && !control.closest("[hidden]")) return control;
  }
  return null;
};

function pointAt(control) {
  clear();
  const box = control.closest("details");
  if (box) box.open = true;
  // A group of buttons is outlined whole, with the focus on the first that can be pressed.
  const focus = control.matches("button, summary, audio") ? control : control.querySelector("button:enabled");
  focus?.focus({ preventScroll: true });
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  control.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
  control.classList.add("is-pointed");
  const timer = setTimeout(() => clear(), OUTLINED_MS);
  clear = () => {
    clearTimeout(timer);
    control.classList.remove("is-pointed");
    clear = () => {};
  };
}

for (const button of document.querySelectorAll("[data-try]"))
  button.addEventListener("click", () => {
    const control = find(button.dataset.try);
    if (control) pointAt(control);
  });
