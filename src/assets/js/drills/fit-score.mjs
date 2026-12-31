// Fits a full-screen Drills box to the height of the screen (amypellegrini/jazzjamweb#148). The
// styles lay it out as one column where there is room for that (drills.css); everything in it but
// the sheet music has the height it has, so the sheet music is what gives way: drawn as wide as the
// column, or as wide as leaves the whole box on the screen.

// Smaller than this it is hard to read, and the box scrolls instead.
const NARROWEST = 420;

export function fitScore(box) {
  const score = box.querySelector(".drills-score");
  const img = score.querySelector("img");

  const fit = () => {
    score.style.width = "";
    if (getComputedStyle(box).display !== "grid") return; // the lesson's box, or a phone's
    // Measured without a scroll bar: one that came up for the unfitted music would narrow the box,
    // and then stay for that, with nothing left to scroll.
    box.style.overflowY = "hidden";
    const over = box.scrollHeight - box.clientHeight;
    const { width, height } = img.getBoundingClientRect();
    box.style.overflowY = "";
    if (over <= 0 || !height) return;
    const fits = Math.floor((height - over) * (width / height));
    score.style.width = `${Math.min(width, Math.max(NARROWEST, fits))}px`;
  };

  // Whatever changes the room there is: the screen, full screen itself, the parts drawn once they
  // have loaded, a line of text that wraps. The music itself is another height in another key.
  const observer = new ResizeObserver(fit);
  for (const part of [box, box.querySelector(".keyboard"), box.querySelector(".drills-transport")]) observer.observe(part);
  img.addEventListener("load", fit);
}
