// Where the Drills box asks for its audio: the base URL of the render endpoint
// (amypellegrini/musicpracticepro#859), set at build time with DRILLS_RENDER_URL.
//
// Left unset, the site is built with no endpoint and the box plays the stand-in in
// src/assets/js/drills/standin.mjs instead, saying so on the page. That is how local, test and
// preview builds work while the endpoint is not live.
module.exports = () => ({
  endpoint: (process.env.DRILLS_RENDER_URL || "").trim(),
});
