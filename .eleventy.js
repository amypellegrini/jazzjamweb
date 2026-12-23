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
