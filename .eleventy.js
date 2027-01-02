module.exports = async function (eleventyConfig) {
  // The block chords article is retired in favour of the course: its source is kept (narration
  // and the video pipeline read it) but not built, and its URL redirects to the course.
  eleventyConfig.ignores.add("src/articles/block-chords/**");
  const { REDIRECTS, redirectFor } = await import("./worker/redirects.mjs");
  eleventyConfig.setServerOptions({
    onRequest: Object.fromEntries(
      Object.keys(REDIRECTS).map((path) => [path, ({ url }) => redirectFor(url)]),
    ),
  });

  // Copy static assets directly to output
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addPassthroughCopy("src/css");
  eleventyConfig.addPassthroughCopy("src/llms.txt");

  // The RevenueCat Web SDK, served from this site rather than a CDN so the version is the one
  // package-lock.json pins. It is only fetched when a signed-in student starts a purchase
  // (src/assets/js/billing/purchases.mjs).
  eleventyConfig.addPassthroughCopy({
    "node_modules/@revenuecat/purchases-js/dist/Purchases.es.js": "assets/vendor/revenuecat/purchases.es.js",
  });

  // Puts a block (a lesson's Drills box) right after the lesson's n-th Exercise box, counting
  // from 1, and leaves the lesson alone when it has no such exercise. The lessons are written by
  // hand, the drills come from course data: this is where the two meet, without the lesson's
  // own markup having to change.
  eleventyConfig.addFilter("afterExercise", (content, ordinal, block) => {
    let seen = 0;
    return content.replace(
      /<details class="exercise">[\s\S]*?<\/details>\n?/g,
      (exercise) => (++seen === ordinal ? exercise + block : exercise),
    );
  });

  // Where a part of the block chords course opens: its cover, the page before its first lesson.
  eleventyConfig.addFilter("partCover", (number) => `/courses/block-chords/part-${number}/`);

  // What an exercise's Drills box plays, shows and is called, from the course data alone.
  const { drillOf } = await import("./scripts/drills/drill-of.mjs");
  eleventyConfig.addFilter("drillOf", drillOf);

  // A lesson that needs a login, or the course bought, is published as its teaser; its whole page
  // goes to _gated/, for the Worker, with the module that hands them all to it.
  // `LESSON_GATE=off npm start` previews the whole lesson at its address: only the dev server
  // listens to it, never a build.
  const { accessTo, gateLesson, publishTeaser, splitLesson, writeGatedLessons } = await import("./scripts/login-gate.mjs");
  const { lessons } = require("./src/courses/block-chords/block-chords.11tydata.json");
  const ungated = process.env.LESSON_GATE === "off" && process.env.ELEVENTY_RUN_MODE === "serve";
  eleventyConfig.addFilter("accessTo", accessTo);
  eleventyConfig.addFilter("gateLesson", gateLesson);
  eleventyConfig.on("eleventy.before", () => writeGatedLessons(lessons));
  eleventyConfig.addTransform("login-gate", function (content) {
    const { url } = this.page;
    if (accessTo(url, lessons) === "open") return content;
    const teaser = publishTeaser(content, { url });
    return ungated ? splitLesson(content).full : teaser;
  });

  // Watch for CSS changes
  eleventyConfig.addWatchTarget("./src/css/");

  let markdownIt = require("markdown-it");
  let markdownItOptions = {
    html: true,
    breaks: true,
    linkify: true,
  };

  eleventyConfig.setLibrary("md", markdownIt(markdownItOptions));

  return {
    dir: {
      input: "src",
      output: "_site",
      includes: "_includes",
      layouts: "_layouts",
    },
    templateFormats: ["html", "md", "njk"],
    htmlTemplateEngine: "njk",
    markdownTemplateEngine: "njk",
  };
};
